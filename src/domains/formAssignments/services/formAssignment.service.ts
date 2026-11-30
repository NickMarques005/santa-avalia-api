import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { FormAssignmentRepository } from "../repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { FormAssignment, SessionFormAssignmentItem } from "@app-types/features/formAssignment/formAssignment.types";
import { IFormAssignedEvaluator } from "@app-types/models/formAssignment.model.types";
import { EventMember } from "@app-types/features/event/event.types";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { checkAndNotifyMainTaskProgress } from "@domains/events/services/eventMainTasks.service";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { refreshEventResultScale } from "@domains/evaluations/services/consolidation.service";
import { assertEvaluatorsNotInProjectGroup } from "@domains/evaluations/services/evaluatorConflict.service";
import { EVALUATION_STARTED_STATUSES } from "@app-types/models/evaluation.model.types";
import { syncEvaluationsAfterAssignmentEdit } from "@domains/evaluations/services/evaluation.service";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { findEvaluatorScheduleViolations, formatScheduleMoment } from "@domains/events/helpers/evaluatorScheduleWindow.helper";
import {
  AssignmentEditEvent,
  EvaluatorsDiff,
  describeAssignmentChanges,
  diffAssignedEvaluators,
  getPublishedAssignmentEventBlock,
  resolveAccessModeChange,
  type AccessMode,
} from "../helpers/assignmentEdit.helper";
import { assertEvaluatorsCanGrade, type GradeCheckEventLike } from "../helpers/evaluatorGrade.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

/**
 * Um vínculo não pode sumir levando junto avaliação já iniciada/concluída (trabalho do avaliador): só chega aqui
 * com avaliação iniciada um projeto despublicado por override de emergência. Nem o override autoriza perder respostas.
 */
const assertAssignmentsHaveNoStartedEvaluations = async (assignmentIds: string[]): Promise<void> => {
  const started = await EvaluationsRepository.countByFormAssignmentsAndStatuses(assignmentIds, EVALUATION_STARTED_STATUSES);
  if (started > 0) {
    throw new ConflictError(
      "Este vínculo tem avaliações em andamento ou concluídas e não pode ser removido — isso apagaria o trabalho dos avaliadores.",
    );
  }
};

/**
 * Apaga as Evaluations pendentes dos vínculos que acabaram de ser removidos — sem isso ficariam órfãs (avaliador
 * veria uma avaliação de um vínculo inexistente). Evaluations só nascem para projeto publicado de evento
 * `in_progress` (`createEvaluationsForProject`/`bulkCreateEvaluationsForEvent`), nunca por criação de vínculo.
 */
const releaseEvaluationsOfRemovedAssignments = async (assignmentIds: string[]): Promise<void> => {
  await EvaluationsRepository.deleteNonStartedByFormAssignments(assignmentIds, EVALUATION_STARTED_STATUSES);
};

const fmt = <T = FormAssignment>(doc: unknown): T =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

const ASSIGNMENT_ACTIVITY_MESSAGE: Record<
  "form-assignment-created" | "form-assignment-updated" | "form-assignment-deleted",
  (formTitle: string, projectName: string, detail?: string) => string
> = {
  "form-assignment-created": (formTitle, projectName) =>
    `Formulário ${bold(formTitle)} vinculado ao projeto ${bold(projectName)}.`,
  "form-assignment-updated": (formTitle, projectName, detail) =>
    `Vínculo entre ${bold(formTitle)} e ${bold(projectName)} foi atualizado${detail ? `: ${detail}` : ""}.`,
  "form-assignment-deleted": (formTitle, projectName) =>
    `Vínculo entre ${bold(formTitle)} e ${bold(projectName)} foi removido.`,
};

const notifyFormAssignmentChange = async (
  assignment: FormAssignment,
  formTitle: string,
  projectName: string,
  userId: string | null | undefined,
  subType: EventResourceSubType,
  kind: keyof typeof ASSIGNMENT_ACTIVITY_MESSAGE,
  detail?: string,
) => {
  try {
    const actingUser = userId ? await userRepo.findUserByUid(userId) : null;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    await recordEventActivity({
      eventId: assignment.eventId,
      kind,
      scope: "form",
      message: ASSIGNMENT_ACTIVITY_MESSAGE[kind](formTitle, projectName, detail),
      entity: { type: "form", label: formTitle },
      actor,
      resources: { formId: assignment.formId, projectId: assignment.projectId },
    });

    emitResourceSocket(
      assignment.eventId,
      "form_assignment",
      subType,
      assignment.id,
      actor?.id ?? userId ?? "system",
      subType === "form_assignment_deleted" ? undefined : assignment,
    );
  } catch (err) {
    console.error("(notifyFormAssignmentChange) Falha ao registrar activity/emitir socket:", err);
  }
};

/**
 * Resolve `{userId, scheduledAt}` -> snapshot completo (`name`/`avatarUrl`/`role`)
 * a partir de `req.event.members` (já populado pelo `loadEvent`) — evita
 * query extra, e garante que só membros de verdade do evento sejam listados
 * como avaliador.
 */
const resolveEvaluatorSnapshots = (
  eventMembers: EventMember[],
  gradedEvaluators: { userId: string; scheduledAt?: string | null; consolidationWeight?: number | null }[],
): IFormAssignedEvaluator[] => {
  return gradedEvaluators.map((ge) => {
    const member = eventMembers.find((m) => m.id === ge.userId);
    if (!member) {
      throw new BadRequestError(`Usuário ${ge.userId} não é membro deste evento.`);
    }
    return {
      userId: new Types.ObjectId(ge.userId),
      name: member.name,
      avatarUrl: member.avatar ?? null,
      role: member.isOrganizer ? "organizador" : member.role,
      scheduledAt: ge.scheduledAt ? new Date(ge.scheduledAt) : null,
      consolidationWeight: ge.consolidationWeight ?? null,
    };
  });
};

/** Conflito de interesse: avaliador integrante do grupo do projeto não pode ser atribuído a ele (400 com o nome). */
const assertNoConflictOfInterest = (
  project: { name?: string | null; groupMembers?: { email?: string | null }[] | null },
  snapshots: IFormAssignedEvaluator[],
) => assertEvaluatorsNotInProjectGroup(project, snapshots.map((s) => ({ userId: String(s.userId), name: s.name })));

/**
 * Edição de vínculo de projeto PUBLICADO (`updateFormAssignmentService`): agenda, modo de acesso e avaliadores seguem
 * editáveis com o evento aberto; o que muda a estrutura/nota do projeto (`relativeWeight`) exige despublicar. Comparar
 * com o valor atual importa — o front manda o formulário inteiro e um valor igual não pode bloquear.
 */
const assertPublishedAssignmentEditAllowed = (
  existing: { relativeWeight?: number | null; accessMode?: string | null; gradedEvaluators?: unknown[] },
  updates: { gradedEvaluators?: unknown[]; accessMode?: string; relativeWeight?: number | null },
  event: AssignmentEditEvent | null | undefined,
): void => {
  const eventBlock = getPublishedAssignmentEventBlock(event);
  if (eventBlock) throw new ConflictError(eventBlock, "EVENT_CLOSED_FOR_ASSIGNMENT_EDIT");

  if (updates.relativeWeight !== undefined && (updates.relativeWeight ?? null) !== (existing.relativeWeight ?? null)) {
    throw new ConflictError("O peso relativo só pode ser alterado com o projeto despublicado.", "ASSIGNMENT_STRUCTURE_LOCKED");
  }

  if (updates.accessMode !== undefined || updates.gradedEvaluators !== undefined) {
    const mode = updates.accessMode ?? existing.accessMode ?? "restricted";
    const count = updates.gradedEvaluators?.length ?? existing.gradedEvaluators?.length ?? 0;
    if (mode === "restricted" && count === 0) {
      throw new BadRequestError("Um vínculo restrito precisa de ao menos um avaliador.", "RESTRICTED_ASSIGNMENT_NEEDS_EVALUATOR");
    }
  }
};

/** Quem já iniciou/concluiu a avaliação deste vínculo não sai dele — apagaria o trabalho do avaliador. */
const assertRemovedEvaluatorsHaveNoStartedEvaluations = async (
  assignmentId: string,
  removed: readonly IFormAssignedEvaluator[],
): Promise<void> => {
  if (removed.length === 0) return;
  const startedIds = new Set(
    await EvaluationsRepository.findStartedEvaluatorIdsByFormAssignment(assignmentId, removed.map((e) => String(e.userId)), EVALUATION_STARTED_STATUSES),
  );
  if (startedIds.size === 0) return;
  const names = removed.filter((e) => startedIds.has(String(e.userId))).map((e) => e.name);
  throw new ConflictError(
    `Não é possível remover ${names.join(", ")}: ${names.length === 1 ? "já iniciou" : "já iniciaram"} a avaliação deste vínculo.`,
    "EVALUATOR_HAS_STARTED_EVALUATION",
    { evaluatorIds: Array.from(startedIds) },
  );
};

/**
 * Horário novo (de quem mudou ou entrou) precisa caber na janela do vínculo. Só olha esses avaliadores: um horário que
 * já ficou fora da janela por mudança de sessão/período não impede editar o resto — o alerta do live é quem avisa.
 */
const assertChangedSchedulesWithinWindow = async (
  assignmentId: string,
  existing: { projectId: unknown; restrictedToSessionPeriod?: boolean | null },
  diff: EvaluatorsDiff<IFormAssignedEvaluator>,
  restrictedToSessionPeriod: boolean | undefined,
  event: AssignmentEditEvent | null | undefined,
): Promise<void> => {
  const changed = [...diff.added, ...diff.rescheduled.map((r) => r.evaluator)].filter((e) => e.scheduledAt);
  if (changed.length === 0) return;

  const sessionAssignment = await ProjectSessionAssignmentRepository.findByFormAssignmentId(assignmentId);
  const session = sessionAssignment ? await EventSessionRepository.findById(String(sessionAssignment.eventSessionId)) : null;
  const violations = findEvaluatorScheduleViolations({
    assignments: [
      {
        id: assignmentId,
        projectId: String(existing.projectId),
        restrictedToSessionPeriod: restrictedToSessionPeriod ?? existing.restrictedToSessionPeriod ?? true,
        evaluators: changed.map((e) => ({ userId: String(e.userId), name: e.name, scheduledAt: e.scheduledAt })),
      },
    ],
    sessionByAssignmentId: new Map(session ? [[assignmentId, session]] : []),
    period: event?.period ?? null,
  });
  if (violations.length === 0) return;

  const zone = event?.period?.timezone || undefined;
  const lines = violations.map((v) => {
    const at = formatScheduleMoment(v.scheduledAt, zone);
    return v.session
      ? `${v.name}: ${at} está fora da sessão (${formatScheduleMoment(v.session.startsAt, zone)} a ${formatScheduleMoment(v.session.endsAt, zone)})`
      : `${v.name}: ${at} está fora do período do evento`;
  });
  throw new BadRequestError(`Horário fora da janela — ${lines.join("; ")}.`, "SCHEDULE_OUTSIDE_WINDOW");
};

/**
 * Bloqueia criação/remoção de FormAssignment de projeto publicado (a edição tem regra própria, acima;
 * regra de 2026-10-07: criar/excluir vínculo exige despublicar o projeto antes).
 */
const assertProjectNotPublishedForAssignmentChange = async (projectId: string): Promise<void> => {
  const project = await ProjectModel.findOne({ _id: projectId, isDeleted: false }).lean();
  if (project?.isPublished) {
    throw new ConflictError("Projeto publicado não permite alterar vínculos de formulário — despublique primeiro.");
  }
};

type CreateOpts = {
  eventId: string;
  projectId: string;
  formId: string;
  gradedEvaluators: { userId: string; scheduledAt?: string | null; consolidationWeight?: number | null }[];
  accessMode: "restricted" | "open";
  openEvaluatorsLimit?: number;
  restrictedToSessionPeriod: boolean;
  relativeWeight?: number | null;
  eventMembers: EventMember[];
  /** Evento carregado (`req.event`) — habilita a checagem de `canGrade` dos avaliadores designados. */
  event?: GradeCheckEventLike | null;
  createdBy?: string | null;
};

export const createFormAssignmentService = async (opts: CreateOpts): Promise<FormAssignment> => {
  const { eventId, projectId, formId, accessMode, openEvaluatorsLimit, restrictedToSessionPeriod, relativeWeight, eventMembers, createdBy } = opts;

  const [form, project] = await Promise.all([
    FormModel.findOne({ _id: formId, isDeleted: false }).lean(),
    ProjectModel.findOne({ _id: projectId, isDeleted: false }).lean(),
  ]);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  if (form.type !== "event" || String(form.eventId) !== eventId) {
    throw new BadRequestError("Formulário não pertence a este evento.");
  }
  if (!project) throw new NotFoundError("Projeto não encontrado.");
  if (String(project.eventId) !== eventId) {
    throw new BadRequestError("Projeto não pertence a este evento.");
  }
  if (project.isPublished) {
    throw new ConflictError("Projeto publicado não aceita novo vínculo de formulário — despublique primeiro.");
  }

  const gradedEvaluators = resolveEvaluatorSnapshots(eventMembers, opts.gradedEvaluators);
  assertEvaluatorsCanGrade(opts.event, opts.gradedEvaluators.map((e) => e.userId));
  await assertNoConflictOfInterest(project, gradedEvaluators);
  const createdByOid = await resolveUserObjectId(createdBy);

  let created;
  try {
    created = await FormAssignmentRepository.create({
      formId: new Types.ObjectId(formId),
      projectId: new Types.ObjectId(projectId),
      eventId: new Types.ObjectId(eventId),
      gradedEvaluators,
      accessMode,
      ...(openEvaluatorsLimit !== undefined ? { openEvaluatorsLimit } : {}),
      restrictedToSessionPeriod,
      relativeWeight: relativeWeight ?? null,
      createdBy: createdByOid,
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      throw new ConflictError("Este formulário já está vinculado a este projeto.");
    }
    throw err;
  }

  // Sincroniza Project.formIds — o cliente nunca escreve isso diretamente.
  await ProjectModel.findByIdAndUpdate(projectId, { $addToSet: { formIds: new Types.ObjectId(formId) } });

  const assignmentOut = fmt<FormAssignment>(created);
  notifyFormAssignmentChange(
    assignmentOut,
    form.title,
    project.name,
    createdBy,
    "form_assignment_created",
    "form-assignment-created",
  );
  // evaluations (EventMainTask) pode ter virado true com esse vínculo.
  checkAndNotifyMainTaskProgress(eventId, createdBy);
  await refreshEventResultScale(eventId);
  return assignmentOut;
};

export interface BulkCreateFormAssignmentItem {
  projectId: string;
  formId: string;
  gradedEvaluators: { userId: string; scheduledAt?: string | null; consolidationWeight?: number | null }[];
  accessMode: "restricted" | "open";
  openEvaluatorsLimit?: number;
  restrictedToSessionPeriod: boolean;
  relativeWeight?: number | null;
}

export interface BulkCreateFormAssignmentsResult {
  createdCount: number;
  created: FormAssignment[];
  failed: { projectId: string; formId: string; reason: string }[];
}

/**
 * Criação em lote (par com bulkDeleteFormAssignmentsService acima) — usada
 * pelo floating panel "Adicionar Vinculação" da página /vinculos, que monta
 * N pares projeto×formulário de uma vez. 1 busca de projetos/forms
 * envolvidos (evita N+1), mas ainda 1 `create` por par (índice único
 * projectId+formId não permite inserção em lote com dedupe atômico) — cada
 * item ruim (projeto/form inexistente, projeto publicado, duplicado) vai pra
 * `failed` sem abortar o restante do lote, mesmo espírito do bulk-delete.
 */
export const bulkCreateFormAssignmentsService = async (
  items: BulkCreateFormAssignmentItem[],
  eventId: string,
  eventMembers: EventMember[],
  createdBy?: string | null,
  event?: GradeCheckEventLike | null,
): Promise<BulkCreateFormAssignmentsResult> => {
  const projectIds = Array.from(new Set(items.map((i) => i.projectId)));
  const formIds = Array.from(new Set(items.map((i) => i.formId)));

  const [projects, forms] = await Promise.all([
    ProjectModel.find({ _id: { $in: projectIds }, eventId, isDeleted: false }).lean(),
    FormModel.find({ _id: { $in: formIds }, eventId, type: "event", isDeleted: false }).lean(),
  ]);
  const projectsById = new Map(projects.map((p) => [String(p._id), p]));
  const formsById = new Map(forms.map((f) => [String(f._id), f]));

  const createdByOid = await resolveUserObjectId(createdBy);

  const created: FormAssignment[] = [];
  const failed: { projectId: string; formId: string; reason: string }[] = [];

  for (const item of items) {
    const project = projectsById.get(item.projectId);
    const form = formsById.get(item.formId);

    if (!project) {
      failed.push({ projectId: item.projectId, formId: item.formId, reason: "Projeto não encontrado neste evento." });
      continue;
    }
    if (!form) {
      failed.push({ projectId: item.projectId, formId: item.formId, reason: "Formulário não encontrado neste evento." });
      continue;
    }
    if (project.isPublished) {
      failed.push({
        projectId: item.projectId,
        formId: item.formId,
        reason: "Projeto publicado não aceita novo vínculo — despublique primeiro.",
      });
      continue;
    }

    try {
      const gradedEvaluators = resolveEvaluatorSnapshots(eventMembers, item.gradedEvaluators);
      assertEvaluatorsCanGrade(event, item.gradedEvaluators.map((e) => e.userId));
      await assertNoConflictOfInterest(project, gradedEvaluators);
      const doc = await FormAssignmentRepository.create({
        formId: new Types.ObjectId(item.formId),
        projectId: new Types.ObjectId(item.projectId),
        eventId: new Types.ObjectId(eventId),
        gradedEvaluators,
        accessMode: item.accessMode,
        ...(item.openEvaluatorsLimit !== undefined ? { openEvaluatorsLimit: item.openEvaluatorsLimit } : {}),
        restrictedToSessionPeriod: item.restrictedToSessionPeriod,
        relativeWeight: item.relativeWeight ?? null,
        createdBy: createdByOid,
      });
      created.push(fmt<FormAssignment>(doc));
    } catch (err: any) {
      const reason =
        err?.code === 11000
          ? "Este formulário já está vinculado a este projeto."
          : userSafeMessage(err, "Erro ao criar vínculo.");
      failed.push({ projectId: item.projectId, formId: item.formId, reason });
    }
  }

  if (created.length > 0) {
    const formIdsByProject = new Map<string, Types.ObjectId[]>();
    for (const a of created) {
      if (!formIdsByProject.has(a.projectId)) formIdsByProject.set(a.projectId, []);
      formIdsByProject.get(a.projectId)!.push(new Types.ObjectId(a.formId));
    }
    await Promise.all(
      Array.from(formIdsByProject.entries()).map(([projectId, projectFormIds]) =>
        ProjectModel.findByIdAndUpdate(projectId, { $addToSet: { formIds: { $each: projectFormIds } } }),
      ),
    );

    created.forEach((a) => {
      const form = formsById.get(a.formId);
      const project = projectsById.get(a.projectId);
      notifyFormAssignmentChange(
        a,
        form?.title ?? "",
        project?.name ?? "",
        createdBy,
        "form_assignment_created",
        "form-assignment-created",
      );
    });
    checkAndNotifyMainTaskProgress(eventId, createdBy);
    await refreshEventResultScale(eventId);
  }

  return { createdCount: created.length, created, failed };
};

export interface ListFormAssignmentsForEventOpts {
  eventId: string;
  search?: string;
  projectId?: string;
  sessionId?: string;
  unassignedOnly?: boolean;
  page: number;
  limit: number;
}

// Compartilhado entre a listagem event-wide e o detalhe de 1 vínculo — ambos
// vêm do mesmo shape de linha denormalizada (Form + Project via $lookup).
const mapSessionFormAssignmentRow = (row: Record<string, unknown>): SessionFormAssignmentItem => ({
  assignmentId: String(row.assignmentId),
  formId: String(row.formId),
  formTitle: row.formTitle as string,
  formThemeColor: row.formThemeColor as string | undefined,
  formStatus: row.formStatus as string | undefined,
  formSnapshotUrl: (row.formSnapshotUrl as string | null | undefined) ?? undefined,
  accessMode: row.accessMode as SessionFormAssignmentItem["accessMode"],
  openEvaluatorsLimit: (row.openEvaluatorsLimit as number | null | undefined) ?? null,
  restrictedToSessionPeriod: (row.restrictedToSessionPeriod as boolean | undefined) ?? true,
  relativeWeight: (row.relativeWeight as number | null | undefined) ?? null,
  gradedEvaluators: ((row.gradedEvaluators as any[]) ?? []).map((ge) => ({
    userId: String(ge.userId),
    name: ge.name as string,
    avatarUrl: (ge.avatarUrl as string | null | undefined) ?? undefined,
    role: ge.role as string,
    scheduledAt: ge.scheduledAt ? new Date(ge.scheduledAt).toISOString() : null,
    consolidationWeight: (ge.consolidationWeight as number | null | undefined) ?? null,
  })),
  projectId: String(row.projectId),
  projectName: row.projectName as string,
  projectAvatarUrl: row.projectAvatarUrl as string | undefined,
  currentSessionId: row.currentSessionId ? String(row.currentSessionId) : null,
});

/**
 * Listagem event-wide denormalizada — alimenta a sidebar de designação, os
 * banners de alerta e a checagem de conflito de drag da tela de Sessões
 * (RDN Sessões do Evento, checklist de backend #1).
 */
export const listFormAssignmentsForEventService = async (opts: ListFormAssignmentsForEventOpts) => {
  if (!Types.ObjectId.isValid(opts.eventId)) throw new BadRequestError("eventId inválido.");
  const result = await FormAssignmentRepository.findForEventPaged(opts);
  const items = result.items.map(mapSessionFormAssignmentRow);
  return { ...result, items };
};

/**
 * Detalhe de 1 vínculo, já denormalizado (mesmo shape de
 * listFormAssignmentsForEventService) — alimenta a página dedicada
 * /projetos/vinculos/:id, que precisa do form/projeto completos numa
 * navegação direta (sem depender do item já estar em memória de uma
 * listagem anterior, como a sidebar antiga dependia).
 */
export const getFormAssignmentDetailService = async (
  id: string,
  eventId: string,
): Promise<SessionFormAssignmentItem> => {
  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("eventId inválido.");
  const row = await FormAssignmentRepository.findByIdDenormalized(id, eventId);
  if (!row) throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento.");
  const item = mapSessionFormAssignmentRow(row);
  // Quem já iniciou/concluiu não pode sair do vínculo — o front desabilita o "remover" desses avaliadores.
  const startedEvaluatorIds = await EvaluationsRepository.findStartedEvaluatorIdsByFormAssignment(
    id,
    item.gradedEvaluators.map((e) => e.userId),
    EVALUATION_STARTED_STATUSES,
  );
  return { ...item, startedEvaluatorIds };
};

export const listFormAssignmentsByProjectService = async (projectId: string): Promise<FormAssignment[]> => {
  const items = await FormAssignmentRepository.findByProject(projectId);
  return items.map((i) => fmt<FormAssignment>(i));
};

export const listFormAssignmentsByFormService = async (formId: string): Promise<FormAssignment[]> => {
  const items = await FormAssignmentRepository.findByForm(formId);
  return items.map((i) => fmt<FormAssignment>(i));
};

export const getFormAssignmentByIdService = async (id: string): Promise<FormAssignment> => {
  const found = await FormAssignmentRepository.findById(id);
  if (!found) throw new NotFoundError("Vínculo formulário×projeto não encontrado.");
  return fmt(found);
};

export const updateFormAssignmentService = async (
  id: string,
  eventId: string,
  updates: {
    gradedEvaluators?: { userId: string; scheduledAt?: string | null; consolidationWeight?: number | null }[];
    accessMode?: "restricted" | "open";
    openEvaluatorsLimit?: number;
    restrictedToSessionPeriod?: boolean;
    relativeWeight?: number | null;
  },
  eventMembers: EventMember[],
  updatedBy?: string | null,
  /** Estado do evento (`req.event`) — projeto publicado só aceita edição com o evento ainda aberto (ver assignmentEdit.helper). */
  event?: (AssignmentEditEvent & Partial<GradeCheckEventLike>) | null,
): Promise<FormAssignment> => {
  const existing = await FormAssignmentRepository.findById(id);
  if (!existing || String(existing.eventId) !== eventId) {
    throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento.");
  }
  const project = await ProjectModel.findOne({ _id: existing.projectId, isDeleted: false }).select("name groupMembers isPublished").lean();
  const published = project?.isPublished === true;
  if (published) assertPublishedAssignmentEditAllowed(existing, updates, event);

  const payload: Record<string, unknown> = {};
  let diff: EvaluatorsDiff<IFormAssignedEvaluator> | null = null;
  if (updates.gradedEvaluators) {
    const snapshots = resolveEvaluatorSnapshots(eventMembers, updates.gradedEvaluators);
    if (project) await assertNoConflictOfInterest(project, snapshots);
    diff = diffAssignedEvaluators<IFormAssignedEvaluator>(existing.gradedEvaluators ?? [], snapshots);
    // Só quem está sendo ADICIONADO: um designado antigo cujo cargo perdeu `canGrade` não trava a edição do resto.
    assertEvaluatorsCanGrade(event?.members ? (event as GradeCheckEventLike) : null, diff.added.map((e) => String(e.userId)));
    await assertRemovedEvaluatorsHaveNoStartedEvaluations(id, diff.removed);
    if (published) {
      await assertChangedSchedulesWithinWindow(id, existing, diff, updates.restrictedToSessionPeriod, event);
    }
    payload.gradedEvaluators = snapshots;
  }
  if (updates.accessMode) payload.accessMode = updates.accessMode;
  if (updates.openEvaluatorsLimit !== undefined) {
    const evaluatorCount = (payload.gradedEvaluators as unknown[] | undefined)?.length ?? existing.gradedEvaluators?.length ?? 0;
    if ((updates.accessMode ?? existing.accessMode) === "open" && updates.openEvaluatorsLimit < evaluatorCount) {
      throw new BadRequestError(
        `O limite (${updates.openEvaluatorsLimit}) não pode ser menor que os ${evaluatorCount} avaliadores já no vínculo.`,
        "OPEN_LIMIT_BELOW_EVALUATORS",
      );
    }
    payload.openEvaluatorsLimit = updates.openEvaluatorsLimit;
  }
  if (updates.restrictedToSessionPeriod !== undefined) {
    payload.restrictedToSessionPeriod = updates.restrictedToSessionPeriod;
  }
  if (updates.relativeWeight !== undefined) payload.relativeWeight = updates.relativeWeight;

  const updatedByOid = await resolveUserObjectId(updatedBy);
  const updated = await FormAssignmentRepository.updateById(id, { ...payload, updatedBy: updatedByOid });
  if (!updated) throw new NotFoundError("Vínculo formulário×projeto não encontrado.");

  const assignmentOut = fmt<FormAssignment>(updated);
  const form = await FormModel.findById(assignmentOut.formId).select("title").lean();
  const changes = describeAssignmentChanges({
    diff: diff ?? { added: [], removed: [], rescheduled: [] },
    accessMode: { from: existing.accessMode, to: updates.accessMode },
    restrictedToSessionPeriod: { from: existing.restrictedToSessionPeriod ?? true, to: updates.restrictedToSessionPeriod },
    timezone: event?.period?.timezone,
  });
  notifyFormAssignmentChange(
    assignmentOut,
    form?.title ?? "",
    project?.name ?? "",
    updatedBy,
    "form_assignment_updated",
    "form-assignment-updated",
    changes.join("; "),
  );

  if (published && diff && event) {
    await syncEvaluationsAfterAssignmentEdit({
      event: { id: eventId, name: event.name ?? "", status: event.status, timezone: event.period?.timezone },
      projectId: String(existing.projectId),
      assignmentId: id,
      hasAddedEvaluators: diff.added.length > 0,
      removedEvaluatorIds: diff.removed.map((e) => String(e.userId)),
      rescheduled: diff.rescheduled.map((r) => ({ evaluatorId: String(r.evaluator.userId), scheduledAt: r.to })),
    });
  }
  return assignmentOut;
};

export const deleteFormAssignmentService = async (
  id: string,
  eventId: string,
  deletedBy?: string | null,
): Promise<void> => {
  const existing = await FormAssignmentRepository.findById(id);
  if (!existing || String(existing.eventId) !== eventId) {
    throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento.");
  }
  await assertProjectNotPublishedForAssignmentChange(String(existing.projectId));
  await assertAssignmentsHaveNoStartedEvaluations([id]);

  const deleted = await FormAssignmentRepository.deleteById(id);
  if (!deleted) throw new NotFoundError("Vínculo formulário×projeto não encontrado.");
  await releaseEvaluationsOfRemovedAssignments([id]);

  // Rompe também a designação de sessão (ProjectSessionAssignment) deste
  // FormAssignment — sem isso ela ficaria órfã, apontando pra um vínculo
  // formulário×projeto que não existe mais.
  await ProjectSessionAssignmentRepository.deleteByFormAssignmentId(id);

  // Sincroniza Project.formIds — só existe 1 FormAssignment por par
  // form×projeto (índice único), então remover este é sempre seguro.
  await ProjectModel.findByIdAndUpdate(existing.projectId, { $pull: { formIds: existing.formId } });

  const assignmentOut = fmt<FormAssignment>(deleted);
  const [form, project] = await Promise.all([
    FormModel.findById(assignmentOut.formId).select("title").lean(),
    ProjectModel.findById(assignmentOut.projectId).select("name").lean(),
  ]);
  notifyFormAssignmentChange(
    assignmentOut,
    form?.title ?? "",
    project?.name ?? "",
    deletedBy,
    "form_assignment_deleted",
    "form-assignment-deleted",
  );
  await refreshEventResultScale(eventId);
};

export interface BulkUpdateAccessModeResult {
  updatedIds: string[];
  /** Já estavam no modo pedido. */
  unchangedIds: string[];
  /** Recusados pela mesma regra da edição individual (ver resolveAccessModeChange). */
  skipped: { id: string; reason: string }[];
  notFoundIds: string[];
}

/**
 * Troca o modo de acesso (aberto/restrito) de vários vínculos de uma vez. Cada vínculo segue a regra da edição
 * individual (resolveAccessModeChange); os recusados não abortam o lote. Avaliações não mudam: quem já está no
 * vínculo continua nele nos dois sentidos.
 */
export const bulkUpdateAccessModeService = async (
  assignmentIds: string[],
  accessMode: AccessMode,
  eventId: string,
  updatedBy?: string | null,
  event?: AssignmentEditEvent | null,
): Promise<BulkUpdateAccessModeResult> => {
  const found = await FormAssignmentRepository.findByIdsForEvent(assignmentIds, eventId);
  const foundIds = new Set(found.map((a) => String(a._id)));
  const publishedProjectIds = await FormAssignmentRepository.findPublishedProjectIds(found.map((a) => a.projectId));

  const result: BulkUpdateAccessModeResult = {
    updatedIds: [],
    unchangedIds: [],
    skipped: [],
    notFoundIds: assignmentIds.filter((id) => !foundIds.has(id)),
  };
  const toUpdate: { assignment: (typeof found)[number]; payload: { accessMode: AccessMode; openEvaluatorsLimit?: number } }[] = [];

  for (const assignment of found) {
    const id = String(assignment._id);
    const change = resolveAccessModeChange(assignment, accessMode, {
      projectPublished: publishedProjectIds.has(String(assignment.projectId)),
      event,
    });
    if (change.kind === "unchanged") result.unchangedIds.push(id);
    else if (change.kind === "skip") result.skipped.push({ id, reason: change.reason });
    else {
      const { kind: _kind, ...payload } = change;
      toUpdate.push({ assignment, payload });
    }
  }
  if (toUpdate.length === 0) return result;

  const updatedByOid = await resolveUserObjectId(updatedBy);
  await Promise.all(
    toUpdate.map(({ assignment, payload }) =>
      FormAssignmentRepository.updateById(String(assignment._id), { ...payload, updatedBy: updatedByOid }),
    ),
  );
  result.updatedIds = toUpdate.map(({ assignment }) => String(assignment._id));

  const [forms, projects] = await Promise.all([
    FormModel.find({ _id: { $in: [...new Set(toUpdate.map(({ assignment }) => String(assignment.formId)))] } }).select("title").lean(),
    ProjectModel.find({ _id: { $in: [...new Set(toUpdate.map(({ assignment }) => String(assignment.projectId)))] } }).select("name").lean(),
  ]);
  const formTitleById = new Map(forms.map((f) => [String(f._id), f.title]));
  const projectNameById = new Map(projects.map((p) => [String(p._id), p.name]));

  for (const { assignment, payload } of toUpdate) {
    const changes = describeAssignmentChanges({
      diff: { added: [], removed: [], rescheduled: [] },
      accessMode: { from: assignment.accessMode, to: accessMode },
    });
    notifyFormAssignmentChange(
      fmt<FormAssignment>({ ...assignment, ...payload }),
      formTitleById.get(String(assignment.formId)) ?? "",
      projectNameById.get(String(assignment.projectId)) ?? "",
      updatedBy,
      "form_assignment_updated",
      "form-assignment-updated",
      changes.join("; "),
    );
  }
  return result;
};

export interface BulkDeleteFormAssignmentsResult {
  deletedCount: number;
  deletedIds: string[];
  notFoundIds: string[];
  /**
   * Vínculos que o delete singular também recusaria — de projeto publicado (despublique primeiro) ou com avaliação
   * já iniciada/concluída (preserva o trabalho dos avaliadores); não são removidos.
   */
  blockedIds: string[];
}

/**
 * Desvinculação em lote (RDN-3, Fase L) — 1 `deleteMany` no lugar de N
 * `deleteOne`. Ids que não pertencem a este evento (ou já não existem mais,
 * ex: removidos por outra aba entre a seleção e o clique) só entram em
 * `notFoundIds`, sem abortar o restante do lote.
 */
export const bulkDeleteFormAssignmentsService = async (
  assignmentIds: string[],
  eventId: string,
  deletedBy?: string | null,
): Promise<BulkDeleteFormAssignmentsResult> => {
  const foundAll = await FormAssignmentRepository.findByIdsForEvent(assignmentIds, eventId);
  const foundAllIds = foundAll.map((a) => String(a._id));
  const notFoundIds = assignmentIds.filter((id) => !foundAllIds.includes(id));

  // Mesma trava do delete singular: vínculo de projeto publicado não sai (o bulk
  // não pode ser um atalho pra contornar). Os bloqueados não abortam o lote.
  const publishedProjectIds = await FormAssignmentRepository.findPublishedProjectIds(foundAll.map((a) => a.projectId));
  const withStartedEvaluations = await EvaluationsRepository.findFormAssignmentIdsWithStatuses(
    foundAll.map((a) => String(a._id)),
    EVALUATION_STARTED_STATUSES,
  );
  const isBlocked = (a: (typeof foundAll)[number]) =>
    publishedProjectIds.has(String(a.projectId)) || withStartedEvaluations.has(String(a._id));
  const found = foundAll.filter((a) => !isBlocked(a));
  const blockedIds = foundAll.filter(isBlocked).map((a) => String(a._id));
  const foundIds = found.map((a) => String(a._id));

  if (foundIds.length === 0) {
    return { deletedCount: 0, deletedIds: [], notFoundIds, blockedIds };
  }

  await FormAssignmentRepository.deleteManyByIds(foundIds);
  await releaseEvaluationsOfRemovedAssignments(foundIds);

  // Rompe as designações de sessão (ProjectSessionAssignment) dos
  // FormAssignments removidos — mesma razão do delete individual.
  await ProjectSessionAssignmentRepository.deleteByFormAssignmentIds(foundIds);

  // Sincroniza Project.formIds — agrupa por projeto pra 1 update por projeto
  // afetado em vez de 1 por assignment removido.
  const formIdsByProject = new Map<string, Types.ObjectId[]>();
  for (const a of found) {
    const projectId = String(a.projectId);
    if (!formIdsByProject.has(projectId)) formIdsByProject.set(projectId, []);
    formIdsByProject.get(projectId)!.push(a.formId);
  }
  await Promise.all(
    Array.from(formIdsByProject.entries()).map(([projectId, formIds]) =>
      ProjectModel.findByIdAndUpdate(projectId, { $pullAll: { formIds } }),
    ),
  );

  const bulkFormIds = Array.from(new Set(found.map((a) => String(a.formId))));
  const bulkProjectIds = Array.from(new Set(found.map((a) => String(a.projectId))));
  const [bulkForms, bulkProjects] = await Promise.all([
    FormModel.find({ _id: { $in: bulkFormIds } }).select("title").lean(),
    ProjectModel.find({ _id: { $in: bulkProjectIds } }).select("name").lean(),
  ]);
  const bulkFormTitleById = new Map(bulkForms.map((f) => [String(f._id), f.title]));
  const bulkProjectNameById = new Map(bulkProjects.map((p) => [String(p._id), p.name]));

  found.forEach((a) => {
    const assignmentOut = fmt<FormAssignment>(a);
    notifyFormAssignmentChange(
      assignmentOut,
      bulkFormTitleById.get(String(a.formId)) ?? "",
      bulkProjectNameById.get(String(a.projectId)) ?? "",
      deletedBy,
      "form_assignment_deleted",
      "form-assignment-deleted",
    );
  });

  await refreshEventResultScale(eventId);
  return { deletedCount: foundIds.length, deletedIds: foundIds, notFoundIds, blockedIds };
};

/**
 * Cascade usado quando o PROJETO (não o vínculo) está sendo excluído —
 * chamado por `deleteProjectService`. Rompe todos os FormAssignments do
 * projeto e as designações de sessão (ProjectSessionAssignment)
 * correspondentes, sem a guarda de "projeto publicado" (a exclusão do
 * projeto já é a decisão) e sem activity/socket por vínculo (a notificação
 * de exclusão do projeto já cobre o evento). Não sincroniza
 * `Project.formIds` — quem chama é responsável por isso (o projeto está
 * sendo removido/soft-deletado, ver `ProjectRepository.softDeleteById`).
 */
export const cascadeUnlinkFormAssignmentsByProject = async (projectId: string): Promise<void> => {
  const assignments = await FormAssignmentRepository.findByProject(projectId);
  if (assignments.length === 0) return;

  const ids = assignments.map((a) => String(a._id));
  await ProjectSessionAssignmentRepository.deleteByFormAssignmentIds(ids);
  await FormAssignmentRepository.deleteManyByIds(ids);
  await releaseEvaluationsOfRemovedAssignments(ids);
  for (const eventId of new Set(assignments.map((a) => String(a.eventId)))) await refreshEventResultScale(eventId);
};

/**
 * Cascade usado quando o FORM está sendo excluído — chamado por
 * `deleteFormService`. Mesma lógica de `cascadeUnlinkFormAssignmentsByProject`,
 * mas aqui os projetos continuam existindo, então `Project.formIds` precisa
 * ser sincronizado (agrupado por projeto, 1 update por projeto afetado).
 */
export const cascadeUnlinkFormAssignmentsByForm = async (formId: string): Promise<void> => {
  const assignments = await FormAssignmentRepository.findByForm(formId);
  if (assignments.length === 0) return;

  const ids = assignments.map((a) => String(a._id));
  await ProjectSessionAssignmentRepository.deleteByFormAssignmentIds(ids);
  await FormAssignmentRepository.deleteManyByIds(ids);
  await releaseEvaluationsOfRemovedAssignments(ids);

  const projectIds = assignments.map((a) => a.projectId);
  await ProjectModel.updateMany({ _id: { $in: projectIds } }, { $pull: { formIds: new Types.ObjectId(formId) } });
};

export const FormAssignmentService = {
  createFormAssignmentService,
  bulkCreateFormAssignmentsService,
  listFormAssignmentsForEventService,
  listFormAssignmentsByProjectService,
  listFormAssignmentsByFormService,
  getFormAssignmentByIdService,
  getFormAssignmentDetailService,
  updateFormAssignmentService,
  deleteFormAssignmentService,
  bulkDeleteFormAssignmentsService,
  bulkUpdateAccessModeService,
  cascadeUnlinkFormAssignmentsByProject,
  cascadeUnlinkFormAssignmentsByForm,
};
