import * as projectRepo from "../../projects/repositories/project.repository";
import * as formRepo from "../../forms/repositories/form.repository";
import * as formAssignmentRepo from "../../formAssignments/repositories/formAssignment.repository";
import { EvaluationsRepository } from "../../evaluations/repositories/evaluations.repository";
import { existsGeneratedReportByEvent } from "../../reports/repositories/report.repository";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { transitionToCompleted } from "../repositories/eventLifecycle.repository";
import { emitEventLifecycleSocket } from "../helpers/emitEventLifecycleSocket.helper";
import {
  EventMainTaskKey,
  EventProgressData,
} from "@app-types/features/event/eventMainTask.types";
import { EVENT_MAIN_TASK_KEYS, EVENT_MAIN_TASK_PHASE } from "../constants/eventMainTasks.constants";
import { getEventWithMembers } from "../helpers/loadEventWithMembers.helper";
import { emitEventMainTaskSocket } from "../helpers/emitEventMainTaskSocket.helper";
import { AcademicEventModel } from "../models/event.model";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { notifyEventProgress, type EventProgressItem } from "./eventProgressNotifications.service";

/**
 * Calcula o `done` das 9 chaves fixas de EventMainTask ao vivo, a partir do
 * estado atual do evento — nunca lido de um campo persistido (ver RDN
 * EventMainTask: "sempre calculado, nunca armazenado").
 */
export const computeEventMainTaskStatuses = async (
  event: AcademicEvent,
): Promise<EventProgressData> => {
  const eventId = event.id;

  const [projects, formsCount, assignedProjectIds, completedEvaluations, hasReport] = await Promise.all([
    projectRepo.findProjectsByEventId(eventId),
    formRepo.countForms({ eventId }),
    formAssignmentRepo.findProjectIdsWithAssignmentByEvent(eventId),
    EvaluationsRepository.countByEventAndStatuses(eventId, ["completed"]),
    existsGeneratedReportByEvent(eventId),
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
    // Ao menos uma avaliação enviada (não descartada). Descartar depois não "desfaz" a conquista (`completedMainTasks`).
    responses: completedEvaluations > 0,
    closed: isEventFinished(event.status),
    // Ao menos um relatório do evento já gerado com sucesso (inclui o temporário que já expirou: o progresso não regride).
    report: hasReport,
  };

  const doneCount = EVENT_MAIN_TASK_KEYS.filter((key) => taskStatuses[key]).length;
  const progress = Math.round((doneCount / EVENT_MAIN_TASK_KEYS.length) * 100);

  return { taskStatuses, progress };
};

/**
 * Encerrado (`closed`) com as 9 tarefas principais feitas ⇒ Concluído (`completed`). CAS no repositório: só um
 * executor vence; quem perde (ou o evento que já mudou) segue em silêncio. Chamada só de dentro do check abaixo,
 * que nunca lança.
 */
const promoteEventToCompleted = async (eventId: string): Promise<void> => {
  const flipped = await transitionToCompleted(eventId);
  if (!flipped) return;
  const updated = await getEventWithMembers(eventId);
  if (updated) emitEventLifecycleSocket(updated, "completed", "system");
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
    const readyToComplete = event.status === "closed" && EVENT_MAIN_TASK_KEYS.every((key) => taskStatuses[key]);

    const newlyCompletedKeys: EventMainTaskKey[] = [];
    for (const key of EVENT_MAIN_TASK_KEYS) {
      if (!taskStatuses[key]) continue;
      const updated = await AcademicEventModel.findOneAndUpdate(
        { _id: eventId, completedMainTasks: { $ne: key } },
        { $addToSet: { completedMainTasks: key } },
      );
      if (updated) newlyCompletedKeys.push(key);
    }
    if (newlyCompletedKeys.length === 0) {
      if (readyToComplete) await promoteEventToCompleted(eventId);
      return;
    }

    const resolvedActorId = actorUid ? await resolveUserObjectId(actorUid) : null;
    const actorId = resolvedActorId ? String(resolvedActorId) : (actorUid ?? "system");

    // Mesmos fatos do socket, gravados por destinatário para quem não está online (catch-up ao entrar no app).
    const progressItems: EventProgressItem[] = [];
    const doneCount = EVENT_MAIN_TASK_KEYS.filter((key) => taskStatuses[key]).length;
    newlyCompletedKeys.forEach((key, index) => {
      emitEventMainTaskSocket(eventId, "main_task_completed", actorId, { key });
      progressItems.push({
        kind: "task",
        key,
        completedTasks: doneCount - (newlyCompletedKeys.length - 1 - index),
        totalTasks: EVENT_MAIN_TASK_KEYS.length,
      });
    });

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
      progressItems.push({ kind: "phase", phase, nextPhase });
    }

    await notifyEventProgress(event, progressItems);

    if (readyToComplete) await promoteEventToCompleted(eventId);
  } catch (err) {
    console.error("(checkAndNotifyMainTaskProgress) Falha ao verificar/emitir progresso:", err);
  }
};

/**
 * Versão barata para caminhos QUENTES (cada avaliação enviada, cada relatório gerado): se a conquista `key` já foi
 * registrada em `completedMainTasks` não recalcula nada (1 consulta indexada por _id); senão faz a verificação completa.
 * Best-effort como a original — nunca lança.
 */
export const checkMainTaskProgressIfPending = async (
  eventId: string | null | undefined,
  key: EventMainTaskKey,
  actorUid: string | null | undefined,
): Promise<void> => {
  if (!eventId) return;
  try {
    if (await AcademicEventModel.exists({ _id: eventId, completedMainTasks: key })) return;
  } catch (err) {
    console.error("(checkMainTaskProgressIfPending) Falha ao consultar a conquista:", err);
    return;
  }
  await checkAndNotifyMainTaskProgress(eventId, actorUid);
};
