import { claimReportLogo } from "@domains/reports/helpers/reportLogoAssets.helper";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import * as eventMembersRepo from "../repositories/eventMembers.repository";
import * as userRepo from "../../users/repositories/user.repository";
import * as disciplineRepo from "../../discipline/repositories/discipline.repository";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { AcademicEventDocument } from "@app-types/models/event.model.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import generateEventSlug from "@utils/helpers/generate/generateResourceSlug.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import {
  EventLifecycleSubType,
  EventPublishSchedule,
} from "@app-types/features/event/event.socket.types";
import { checkAndNotifyMainTaskProgress } from "./eventMainTasks.service";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { CreateEventResponse } from "../dtos/eventCore.dto";
import {
  cancelEventLifecycleJobs,
  syncEventLifecycleJobs,
} from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";
import { computeEventReadiness, computePublishSchedule } from "./eventPublishReadiness.service";
import { emitEventLifecycleSocket } from "../helpers/emitEventLifecycleSocket.helper";
import { DEFAULT_EVENT_TIMEZONE } from "../helpers/effectiveEventDates.helper";
import { formatEventDateTime } from "../helpers/eventDateFormat.helper";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_PENDING_STATUSES, EVALUATION_STARTED_STATUSES } from "@app-types/models/evaluation.model.types";
import type { EventReadinessIssue } from "@app-types/features/event/event.readiness.types";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { HttpError, UnprocessableEntityError } from "@utils/errors";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

/** Código devolvido quando publicar é recusado por pendências (o front abre o diálogo de pendências). */
export const EVENT_NOT_READY_CODE = "EVENT_NOT_READY";
/** Código devolvido quando despublicar é recusado por haver avaliações em andamento/concluídas. */
export const EVENT_HAS_EVALUATIONS_CODE = "EVENT_HAS_EVALUATIONS";

const EVENT_LIFECYCLE_ACTIVITY: Partial<
  Record<
    EventLifecycleSubType,
    {
      kind: EventActivityKind;
      actorMessage: (actorName: string, eventName: string) => string;
      fallbackMessage: (eventName: string) => string;
    }
  >
> = {
  archived: {
    kind: "event-archived",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} arquivou o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi arquivado.`,
  },
  unarchived: {
    kind: "event-unarchived",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} desarquivou o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi desarquivado.`,
  },
  deleted: {
    kind: "event-deleted",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} excluiu o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi excluído.`,
  },
  published: {
    kind: "event-published",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} publicou o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi publicado.`,
  },
  unpublished: {
    kind: "event-unpublished",
    actorMessage: (actorName, eventName) =>
      `${bold(actorName)} despublicou o evento ${bold(eventName)}.`,
    fallbackMessage: (eventName) => `O evento ${bold(eventName)} foi despublicado.`,
  },
};

/**
 * Registra a EventActivity e emite `kind: "lifecycle"` na room do evento para
 * transições de estado (arquivar/desarquivar/excluir — RDN 1.2).
 */
const notifyEventLifecycleChange = async (
  event: AcademicEvent,
  userId: string,
  subType: EventLifecycleSubType,
  kindOverride?: EventActivityKind,
  extra?: { schedule?: EventPublishSchedule },
) => {
  const actingUser = await userRepo.findUserByUid(userId);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;
  const meta = EVENT_LIFECYCLE_ACTIVITY[subType];

  // Subtypes sem entrada aqui (started/completed/…) são transições do agendador: emitem socket mas
  // o registro de EventActivity delas entra junto com o EventTransitionService (Fase 2).
  if (meta) {
    await recordEventActivity({
      eventId: event.id,
      kind: kindOverride ?? meta.kind,
      scope: "event-info",
      message: actor
        ? meta.actorMessage(actor.name, event.name)
        : meta.fallbackMessage(event.name),
      entity: {
        type: "event-info",
        label: event.name,
        avatarUrl: event.image?.url ?? null,
      },
      actor,
    });
  }

  emitEventLifecycleSocket(event, subType, actor?.id ?? userId, extra);
};

/**
 * Remove os jobs do evento sem nunca falhar a ação do usuário: o estado já mudou e todo processador reconfere
 * o Mongo antes de agir (job que sobrar vira no-op). Usado em arquivar/excluir.
 */
const cancelJobsBestEffort = async (eventId: string, action: string) => {
  try {
    await cancelEventLifecycleJobs(eventId);
  } catch (err) {
    console.error(`(${action}) Falha ao cancelar jobs de ciclo de vida:`, err);
  }
};

/**
 * Avisa os membros do evento (menos quem executou a ação) — notificações #6 (publicado, só in-app) e
 * #12 (despublicado, P0 in-app + push). Os canais reais saem da política + preferências de cada
 * destinatário no processador de notificações; aqui só se escolhe o gatilho. `dedupeKey` inclui o
 * instante da ação para que publicar → despublicar → publicar de novo notifique de novo, mas um retry
 * do mesmo request não duplique.
 */
const notifyMembersOfLifecycleChange = async (
  event: AcademicEvent,
  actorUid: string,
  opts: {
    trigger: "event_published" | "event_schedule_changed";
    subType: "published" | "unpublished";
    title: string;
    message: string;
    dedupeKey: string;
  },
) => {
  const [actorOid, actingUser] = await Promise.all([
    resolveUserObjectId(actorUid),
    userRepo.findUserByUid(actorUid),
  ]);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;
  const recipients = (event.memberIds ?? [])
    .map(String)
    .filter((memberId) => memberId !== String(actorOid ?? ""));

  await Promise.allSettled(
    recipients.map((memberId) =>
      NotificationService.dispatchNotification({
        userId: memberId,
        title: opts.title,
        message: opts.message,
        type: "event",
        trigger: opts.trigger,
        subType: opts.subType,
        dedupeKey: opts.dedupeKey,
        content: {
          eventId: event.id,
          eventName: event.name,
          eventDate: event.effectiveStartAt ?? undefined,
          actor: actor
            ? { id: actor.id, name: actor.name, avatarUrl: actor.avatarUrl ?? undefined }
            : undefined,
        },
      }),
    ),
  );
};

/**
 * Arquiva o evento (reversível — RDN 1.2). Requer canEditEvent, já verificado
 * pelo middleware. Idempotente: 409 se já estava arquivado.
 */
export const archiveEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const user = await userRepo.findUserByUid(userId);
  const updated = await eventLifecycleRepo.archiveEvent(
    eventId,
    user?._id as Types.ObjectId | undefined,
  );
  if (!updated) throw new ConflictError("Evento já está arquivado.");

  // Evento arquivado não transiciona sozinho (o serviço de transição ignora arquivados); sem jobs soltos.
  await cancelJobsBestEffort(eventId, "archiveEvent");

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "archived").catch((err) => {
    console.error(
      "(archiveEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};

/**
 * Desarquiva o evento — ação não-destrutiva, sem confirmação pesada no
 * frontend (RDN 1.2). Idempotente: 409 se já não estava arquivado.
 */
export const unarchiveEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const updated = await eventLifecycleRepo.unarchiveEvent(eventId);
  if (!updated) throw new ConflictError("Evento não está arquivado.");

  // Volta a ser agendável: recria os jobs a partir do Mongo (se já passou do horário, o reconciliador/job
  // imediato executa a transição vencida). Best-effort — o reconciliador cura de qualquer forma.
  try {
    await syncEventLifecycleJobs(updated.toObject() as never);
  } catch (err) {
    console.error("(unarchiveEvent) Falha ao recriar jobs de ciclo de vida:", err);
  }

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "unarchived").catch((err) => {
    console.error(
      "(unarchiveEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};

export interface PublishEventResult {
  event: AcademicEvent;
  schedule: EventPublishSchedule;
  /** Avisos não bloqueantes (ex.: sem descrição) que existiam no momento de publicar. */
  warnings: EventReadinessIssue[];
}

/**
 * Publica o evento (Fase 1). Sequência:
 * 1. Estado: não arquivado/removido/publicado e em `draft`.
 * 2. Prontidão recalculada AQUI (fonte única — nunca confia no front): qualquer blocker → 422 com a
 *    lista em `data` (`EVENT_NOT_READY`). Isso inclui `end` no passado; `start` no passado é permitido
 *    (o job de start roda na hora e o de end sempre passa pelo start antes).
 * 3. Transição atômica `draft → upcoming` (guarda contra publicação concorrente).
 * 4. Sincroniza os jobs do ciclo de vida (`syncEventLifecycleJobs`: start, end, lembretes, "falta pouco").
 *    Falha ao agendar DESFAZ a publicação (compensação) — o organizador fica sabendo na hora, em vez de ter um
 *    evento "publicado" que não vai iniciar sozinho. Isso se mantém na Fase 2 de propósito: o reconciliador
 *    também roda sobre o Redis, então ele cura a PERDA posterior de jobs, não um Redis que recusa agendar agora.
 * 5. Efeitos: activity + socket `published` (com a agenda) e notificação #6 aos membros. Como `period`
 *    fica travado após publicar (ver `updateEventInfo`), os jobs só nascem uma vez por publicação.
 */
export const publishEvent = async (eventId: string, userId: string): Promise<PublishEventResult> => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventCoreRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");
  const source = event.toObject() as unknown as Record<string, any>;

  if (source.isArchived) throw new ConflictError("Evento arquivado — desarquive para publicar.", "EVENT_ARCHIVED");
  if (source.isPublished) throw new ConflictError("Evento já está publicado.");
  if (source.status && source.status !== "draft") {
    throw new ConflictError(`Evento com status "${source.status}" não pode ser publicado.`);
  }

  const readiness = await computeEventReadiness(source as any);
  if (!readiness.canPublish) {
    const blockers = readiness.issues.filter((i) => i.severity === "blocker");
    throw new UnprocessableEntityError(
      `O evento tem ${blockers.length} ${blockers.length === 1 ? "pendência" : "pendências"} que impedem a publicação.`,
      EVENT_NOT_READY_CODE,
      readiness,
    );
  }

  const updated = await eventLifecycleRepo.publishEvent(eventId);
  if (!updated) throw new ConflictError("Evento já está publicado.");

  const schedule = computePublishSchedule(updated)!;
  try {
    await syncEventLifecycleJobs(updated.toObject() as never);
  } catch (err) {
    console.error("(publishEvent) Falha ao agendar jobs de ciclo de vida — desfazendo a publicação:", err);
    try {
      await eventLifecycleRepo.unpublishEvent(eventId);
      await cancelEventLifecycleJobs(eventId);
    } catch (rollbackErr) {
      console.error("(publishEvent) Falha ao desfazer a publicação após erro de agendamento:", rollbackErr);
    }
    throw new HttpError(
      "Não foi possível agendar o início e o fim do evento. A publicação foi desfeita — tente novamente em instantes.",
      503,
      "EVENT_SCHEDULE_FAILED",
    );
  }

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "published", undefined, { schedule }).catch((err) => {
    console.error(
      "(publishEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });
  notifyMembersOfLifecycleChange(mapped, userId, {
    trigger: "event_published",
    subType: "published",
    title: "Evento publicado",
    message: schedule.startsImmediately
      ? `O evento ${bold(mapped.name)} foi publicado e já está em andamento.`
      : `O evento ${bold(mapped.name)} foi publicado e começa em ${formatEventDateTime(schedule.scheduledStartAt)}.`,
    dedupeKey: `event-published:${mapped.id}:${new Date(mapped.publishedAt ?? Date.now()).getTime()}`,
  }).catch((err) => {
    console.error("(publishEvent) Falha ao notificar membros:", err);
  });
  // published (EventMainTask) virou true com essa publicação.
  checkAndNotifyMainTaskProgress(mapped.id, userId);

  return {
    event: mapped,
    schedule,
    warnings: readiness.issues.filter((i) => i.severity === "warning"),
  };
};

/**
 * Despublica o evento. Bloqueia (409 `EVENT_HAS_EVALUATIONS`) se já houver avaliação em andamento,
 * pausada ou concluída — o override de emergência (organizador/admin) é o único caminho nesse caso.
 */
export const unpublishEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventCoreRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  return unpublishEventInternal(eventId, userId, { override: false });
};

/**
 * Despublica ignorando a guarda de avaliações em andamento/concluídas — ação
 * de risco elevado, só organizer/admin (garantido pelo middleware de rota,
 * não `canPublish`). Sempre grava EventActivity com kind próprio.
 */
export const emergencyUnpublishEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const event = await eventCoreRepo.findEventById(eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  return unpublishEventInternal(eventId, userId, {
    override: true,
    kindOverride: "event-emergency-unpublished",
  });
};

const unpublishEventInternal = async (
  eventId: string,
  userId: string,
  opts: { override: boolean; kindOverride?: EventActivityKind },
) => {
  // Só dá para despublicar antes de começar. Em andamento já há avaliadores trabalhando (e avaliações a apagar);
  // terminado, voltar a rascunho ressuscitaria um encerrado/cancelado e o reagendaria. Vale também para o override
  // de emergência — ele só contorna a guarda de avaliações, não o estado do evento.
  const current = await eventCoreRepo.findEventById(eventId);
  if (current?.isPublished && current.status === "in_progress") {
    throw new ConflictError(
      "Evento em andamento não pode ser despublicado — encerre ou cancele o evento.",
      "EVENT_IN_PROGRESS",
    );
  }
  if (current?.isPublished && (isEventFinished(current.status) || current.status === "cancelled")) {
    throw new ConflictError(
      `Evento ${isEventFinished(current.status) ? "encerrado" : "cancelado"} não pode ser despublicado.`,
      "EVENT_ALREADY_FINISHED",
    );
  }

  if (!opts.override) {
    const startedEvaluations = await EvaluationsRepository.countByEventAndStatuses(
      eventId,
      EVALUATION_STARTED_STATUSES,
    );
    if (startedEvaluations > 0) {
      throw new ConflictError(
        `O evento tem ${startedEvaluations} ${startedEvaluations === 1 ? "avaliação em andamento ou concluída" : "avaliações em andamento ou concluídas"} — despublicar exige o override de emergência (organizador/admin).`,
        EVENT_HAS_EVALUATIONS_CODE,
        { startedEvaluations },
      );
    }
  }

  const updated = await eventLifecycleRepo.unpublishEvent(eventId);
  if (!updated) throw new ConflictError("Evento não está publicado.");

  // Best-effort: o estado já voltou a `draft` e os processadores conferem o status antes de agir (job
  // que sobrar vira no-op); republicar remove jobs antigos antes de agendar (`syncEventLifecycleJobs`).
  try {
    await cancelEventLifecycleJobs(eventId);
  } catch (err) {
    console.error("(unpublishEvent) Falha ao cancelar jobs de ciclo de vida:", err);
  }

  // Evento em `draft` não é avaliável: apaga as avaliações ainda sem trabalho (evento despublicado estando
  // `in_progress`). Republicar → `event-start` → `bulkCreateEvaluationsForEvent` recria as dos projetos publicados.
  // Iniciadas/concluídas (só no override de emergência) ficam. Best-effort, como o cancelamento de jobs.
  try {
    await EvaluationsRepository.deleteByEventAndStatuses(eventId, EVALUATION_PENDING_STATUSES);
  } catch (err) {
    console.error("(unpublishEvent) Falha ao descartar Evaluations pendentes:", err);
  }

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "unpublished", opts.kindOverride).catch((err) => {
    console.error(
      "(unpublishEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });
  notifyMembersOfLifecycleChange(mapped, userId, {
    trigger: "event_schedule_changed",
    subType: "unpublished",
    title: "Evento despublicado",
    message: `O evento ${bold(mapped.name)} foi despublicado e voltou a ser rascunho.`,
    dedupeKey: `event-unpublished:${mapped.id}:${new Date(mapped.updatedAt ?? Date.now()).getTime()}`,
  }).catch((err) => {
    console.error("(unpublishEvent) Falha ao notificar membros:", err);
  });

  return mapped;
};

/**
 * Soft delete do evento via lifecycle plugin.
 * A permissao ja foi verificada pelo middleware requireOrganizer.
 */
export const deleteEvent = async (eventId: string, userId: string) => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  // Excluir um evento em andamento derrubaria avaliações em curso; e resultados já publicados sumiriam da área
  // pública — quem excluiu precisa antes encerrar o evento / despublicar os resultados (decisão explícita).
  const current = await eventCoreRepo.findEventById(eventId);
  if (current?.status === "in_progress") {
    throw new ConflictError(
      "Evento em andamento não pode ser excluído — encerre ou cancele o evento antes.",
      "EVENT_IN_PROGRESS",
    );
  }
  if (current && isEventFinished(current.status) && current.lifecycle?.resultsPublishedAt) {
    throw new ConflictError(
      "Os resultados deste evento estão publicados — despublique os resultados antes de excluir o evento.",
      "EVENT_RESULTS_PUBLISHED",
    );
  }

  const user = await userRepo.findUserByUid(userId);
  const deleted = await eventLifecycleRepo.softDeleteEvent(
    eventId,
    user?._id as Types.ObjectId | undefined,
  );
  if (!deleted) throw new NotFoundError("Evento não encontrado para remover.");
  await cancelJobsBestEffort(eventId, "deleteEvent");

  // Imagem não é deletada no soft delete — só quando o admin excluir de vez
  // via adminEventManagement (a implementar), junto com o hard delete.

  const mapped = formatEntityId(deleted, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyEventLifecycleChange(mapped, userId, "deleted").catch((err) => {
    console.error(
      "(deleteEvent) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return deleted;
};

/**
 * Duplica a estrutura administrativa do evento (info básica, settings,
 * disciplinas) sem carregar dados de execução — RDN 1.2. Projetos,
 * formulários, membros, horários, avaliações e activity nunca são copiados.
 * Evento novo sempre nasce em "draft", sem period, só com o autor como
 * organizer/membro.
 */
/** Copia as configurações; a cópia é dona da própria referência da logo dos relatórios (sem ela, soltar a do original apagaria a logo da cópia). */
const copySettingsWithOwnLogo = async (source: any) => {
  const settings = JSON.parse(JSON.stringify(source ?? {}));
  const appearance = settings.reports?.appearance;
  if (!appearance?.logoImageId) return settings;
  try {
    settings.reports.appearance = await claimReportLogo(appearance);
  } catch (error) {
    console.warn("(duplicateEvent) Logo dos relatórios não copiada:", error);
    delete appearance.logoImageId;
    delete appearance.logoUrl;
  }
  return settings;
};

export const duplicateEvent = async (
  eventId: string,
  userId: string,
): Promise<CreateEventResponse> => {
  if (!Types.ObjectId.isValid(eventId))
    throw new BadRequestError("ID inválido.");

  const user = await userRepo.findUserByUid(userId);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const source = await eventCoreRepo.findEventById(eventId);
  if (!source) throw new NotFoundError("Evento não encontrado.");
  const sourceAny = source as any;

  const newName = `${sourceAny.name} (cópia)`.slice(0, 120);
  const slug = generateEventSlug(newName);

  // Duplica o asset no storage — nunca reaproveita o mesmo imageId, senão
  // um soft-delete do evento original (que deleta a imagem) quebraria a cópia.
  let duplicatedImage: { url: string; imageId: string | null } | null = null;
  if (sourceAny.image?.imageId) {
    try {
      const copied = await objectStorageService.duplicateImage(
        sourceAny.image.imageId,
        "event",
      );
      duplicatedImage = { url: copied.url, imageId: copied.imageId };
    } catch (err) {
      console.warn(
        "(duplicateEvent) Falha ao duplicar imagem no storage:",
        err,
      );
    }
  }

  const toSave: Partial<AcademicEventDocument> & Record<string, unknown> = {
    name: newName,
    slug,
    shortDescription: sourceAny.shortDescription ?? null,
    description: sourceAny.description ?? null,
    // Período nunca é herdado — evita datas passadas/conflitantes (RDN 1.2).
    period: null,
    effectiveStartAt: null,
    effectiveEndAt: null,
    location: sourceAny.location ?? null,
    image: duplicatedImage,
    organizerIds: [user._id],
    memberIds: [user._id],
    disciplineIds: [],
    projectIds: [],
    settings: await copySettingsWithOwnLogo(sourceAny.settings),
    isPublished: false,
    isFeatured: false,
    status: "draft",
    createdBy: user._id,
  };

  let created;
  try {
    created = await eventCoreRepo.createEvent(toSave);
  } catch (err: any) {
    if (err?.code === 11000 || err?.code === 11001) {
      throw new ConflictError(
        "Já existe um evento com este identificador. Tente outro nome.",
      );
    }
    throw err;
  }

  await eventMembersRepo.createEventMembership(
    String(created._id),
    user._id as Types.ObjectId,
    "direct_add",
  );

  // Disciplinas são categorias reutilizáveis, não dados de execução — únicas
  // entidades relacionadas que o RDN pede pra duplicar de fato (não referenciar).
  const sourceDisciplines = await disciplineRepo.findDisciplines({
    eventId,
    limit: 1000,
  });
  if (sourceDisciplines.length > 0) {
    const newDisciplines = await Promise.all(
      sourceDisciplines.map((d: any) =>
        disciplineRepo.createDiscipline({
          name: d.name,
          description: d.description ?? "",
          image: d.image ?? null,
          eventId: String(created._id),
          createdBy: user._id as Types.ObjectId,
        }),
      ),
    );
    await eventCoreRepo.updateEvent(created._id, {
      disciplineIds: newDisciplines.map((d) => d._id) as any,
    } as any);
  }

  return {
    id: String(created._id),
    name: created.name,
    slug: created.slug!,
  };
};
