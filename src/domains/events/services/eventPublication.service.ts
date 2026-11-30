import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
import { EventPublishSchedule } from "@app-types/features/event/event.socket.types";
import { checkAndNotifyMainTaskProgress } from "./eventMainTasks.service";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { cancelEventLifecycleJobs, syncEventLifecycleJobs } from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";
import { computeEventReadiness, computePublishSchedule } from "./eventPublishReadiness.service";
import { formatEventDateTime } from "../helpers/eventDateFormat.helper";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_PENDING_STATUSES, EVALUATION_STARTED_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import type { EventReadinessIssue } from "@app-types/features/event/event.readiness.types";
import { HttpError, UnprocessableEntityError } from "@utils/errors";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { EVENT_HAS_EVALUATIONS_CODE, EVENT_NOT_READY_CODE, notifyEventLifecycleChange, notifyMembersOfLifecycleChange } from "./eventLifecycle.shared";

export interface PublishEventResult {
  event: AcademicEvent;
  schedule: EventPublishSchedule;
  /** Avisos não bloqueantes (ex.: sem descrição) que existiam no momento de publicar. */
  warnings: EventReadinessIssue[];
}

/**
 * Publica o evento. Sequência:
 * 1. Estado: não arquivado/removido/publicado e em `draft`.
 * 2. Prontidão recalculada AQUI (fonte única — nunca confia no front): qualquer blocker → 422 com a
 *    lista em `data` (`EVENT_NOT_READY`). Isso inclui `end` no passado; `start` no passado é permitido
 *    (o job de start roda na hora e o de end sempre passa pelo start antes).
 * 3. Transição atômica `draft → upcoming` (guarda contra publicação concorrente).
 * 4. Sincroniza os jobs do ciclo de vida (`syncEventLifecycleJobs`: start, end, lembretes, "falta pouco").
 *    Falha ao agendar DESFAZ a publicação (compensação) — o organizador fica sabendo na hora, em vez de ter um
 *    evento "publicado" que não vai iniciar sozinho. Isso é de propósito: o reconciliador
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
