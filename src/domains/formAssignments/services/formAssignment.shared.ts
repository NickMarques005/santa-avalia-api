import { Types } from "mongoose";
import { BadRequestError, ConflictError } from "@utils/errors";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { FormAssignment } from "@app-types/features/formAssignment/formAssignment.types";
import { IFormAssignedEvaluator } from "@domains/formAssignments/models/formAssignment.model.types";
import { EventMember } from "@app-types/features/event/event.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { assertEvaluatorsNotInProjectGroup } from "@domains/evaluations/services/evaluatorConflict.service";
import { EVALUATION_STARTED_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { findEvaluatorScheduleViolations, formatScheduleMoment } from "@domains/events/helpers/evaluatorScheduleWindow.helper";
import { AssignmentEditEvent, EvaluatorsDiff, getPublishedAssignmentEventBlock } from "../helpers/assignmentEdit.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import * as projectRepo from "@domains/projects/repositories/project.repository";

/**
 * Um vínculo não pode sumir levando junto avaliação já iniciada/concluída (trabalho do avaliador): só chega aqui
 * com avaliação iniciada um projeto despublicado por override de emergência. Nem o override autoriza perder respostas.
 */
export const assertAssignmentsHaveNoStartedEvaluations = async (assignmentIds: string[]): Promise<void> => {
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
export const releaseEvaluationsOfRemovedAssignments = async (assignmentIds: string[]): Promise<void> => {
  await EvaluationsRepository.deleteNonStartedByFormAssignments(assignmentIds, EVALUATION_STARTED_STATUSES);
};

export const fmt = <T = FormAssignment>(doc: unknown): T =>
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

export const notifyFormAssignmentChange = async (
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
export const resolveEvaluatorSnapshots = (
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
export const assertNoConflictOfInterest = (
  project: { name?: string | null; groupMembers?: { email?: string | null }[] | null },
  snapshots: IFormAssignedEvaluator[],
) => assertEvaluatorsNotInProjectGroup(project, snapshots.map((s) => ({ userId: String(s.userId), name: s.name })));

/**
 * Edição de vínculo de projeto PUBLICADO (`updateFormAssignmentService`): agenda, modo de acesso e avaliadores seguem
 * editáveis com o evento aberto; o que muda a estrutura/nota do projeto (`relativeWeight`) exige despublicar. Comparar
 * com o valor atual importa — o front manda o formulário inteiro e um valor igual não pode bloquear.
 */
export const assertPublishedAssignmentEditAllowed = (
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
export const assertRemovedEvaluatorsHaveNoStartedEvaluations = async (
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
export const assertChangedSchedulesWithinWindow = async (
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
export const assertProjectNotPublishedForAssignmentChange = async (projectId: string): Promise<void> => {
  const project = await projectRepo.findActiveProjectLean(projectId);
  if (project?.isPublished) {
    throw new ConflictError("Projeto publicado não permite alterar vínculos de formulário — despublique primeiro.");
  }
};
