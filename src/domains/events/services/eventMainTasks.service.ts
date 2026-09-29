import * as projectRepo from "../../projects/repositories/project.repository";
import * as formRepo from "../../forms/repositories/form.repository";
import * as formAssignmentRepo from "../../formAssignments/repositories/formAssignment.repository";
import { AcademicEvent } from "@app-types/features/event/event.types";
import {
  EventMainTaskKey,
  EventProgressData,
} from "@app-types/features/event/eventMainTask.types";
import { EVENT_MAIN_TASK_KEYS, EVENT_MAIN_TASK_PHASE } from "../constants/eventMainTasks.constants";
import { getEventWithMembers } from "../helpers/loadEventWithMembers.helper";
import { emitEventMainTaskSocket } from "../helpers/emitEventMainTaskSocket.helper";
import { AcademicEventModel } from "../models/event.model";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";

/**
 * Calcula o `done` das 9 chaves fixas de EventMainTask ao vivo, a partir do
 * estado atual do evento — nunca lido de um campo persistido (ver RDN
 * EventMainTask: "sempre calculado, nunca armazenado").
 */
export const computeEventMainTaskStatuses = async (
  event: AcademicEvent,
): Promise<EventProgressData> => {
  const eventId = event.id;

  const [projects, formsCount, assignedProjectIds] = await Promise.all([
    projectRepo.findProjectsByEventId(eventId),
    formRepo.countForms({ eventId }),
    formAssignmentRepo.findProjectIdsWithAssignmentByEvent(eventId),
  ]);

  const assignedSet = new Set(assignedProjectIds);
  const hasProjects = projects.length > 0;
  const everyProjectHasAssignment =
    hasProjects && projects.every((p) => assignedSet.has(String(p._id)));

  const taskStatuses: Partial<Record<EventMainTaskKey, boolean>> = {
    basic_info: Boolean(event.description) && Boolean(event.effectiveStartAt) && Boolean(event.effectiveEndAt),
    members: (event.memberIds ?? []).length > 1,
    resources: hasProjects,
    forms: formsCount > 0,
    evaluations: everyProjectHasAssignment,
    published: event.isPublished === true,
    // TODO: depende do futuro sistema de preenchimento de avaliação/respostas
    // (domínio `evaluations` atual é resíduo morto, sem service implementado).
    responses: false,
    closed: event.status === "completed",
    // TODO: depende do futuro sistema de geração de relatórios
    // (`src/domains/reports` ainda não implementado).
    report: false,
  };

  const doneCount = EVENT_MAIN_TASK_KEYS.filter((key) => taskStatuses[key]).length;
  const progress = Math.round((doneCount / EVENT_MAIN_TASK_KEYS.length) * 100);

  return { taskStatuses, progress };
};

/**
 * Chamada fire-and-forget a partir de qualquer ação que possa fazer um
 * EventMainTask virar `true` (adicionar membro, criar projeto/form/form-
 * assignment, publicar evento — ver call sites). Recalcula tudo do zero
 * (mesma função acima), e só emite `kind:"task"` pros marcos/fases que
 * "virarem true agora" — idempotência via `Academic_Event.completedMainTasks`/
 * `completedMainPhases` (guarda atômica, nunca fonte de verdade do progresso
 * em si, que continua sempre calculado ao vivo).
 */
export const checkAndNotifyMainTaskProgress = async (
  eventId: string,
  actorUid: string | null | undefined,
): Promise<void> => {
  try {
    const event = await getEventWithMembers(eventId);
    if (!event) return;

    const { taskStatuses } = await computeEventMainTaskStatuses(event);

    const newlyCompletedKeys: EventMainTaskKey[] = [];
    for (const key of EVENT_MAIN_TASK_KEYS) {
      if (!taskStatuses[key]) continue;
      const updated = await AcademicEventModel.findOneAndUpdate(
        { _id: eventId, completedMainTasks: { $ne: key } },
        { $addToSet: { completedMainTasks: key } },
      );
      if (updated) newlyCompletedKeys.push(key);
    }
    if (newlyCompletedKeys.length === 0) return;

    const resolvedActorId = actorUid ? await resolveUserObjectId(actorUid) : null;
    const actorId = resolvedActorId ? String(resolvedActorId) : (actorUid ?? "system");

    for (const key of newlyCompletedKeys) {
      emitEventMainTaskSocket(eventId, "main_task_completed", actorId, { key });
    }

    const touchedPhases = new Set(newlyCompletedKeys.map((key) => EVENT_MAIN_TASK_PHASE[key]));
    for (const phase of touchedPhases) {
      const keysInPhase = EVENT_MAIN_TASK_KEYS.filter((key) => EVENT_MAIN_TASK_PHASE[key] === phase);
      const phaseComplete = keysInPhase.every((key) => taskStatuses[key]);
      if (!phaseComplete) continue;

      const updatedEvent = await AcademicEventModel.findOneAndUpdate(
        { _id: eventId, completedMainPhases: { $ne: phase } },
        { $addToSet: { completedMainPhases: phase } },
      );
      if (!updatedEvent) continue; // fase já celebrada antes

      const nextPhase = phase < 4 ? phase + 1 : null;
      emitEventMainTaskSocket(eventId, "main_task_phase_completed", actorId, { phase, nextPhase });
    }
  } catch (err) {
    console.error("(checkAndNotifyMainTaskProgress) Falha ao verificar/emitir progresso:", err);
  }
};
