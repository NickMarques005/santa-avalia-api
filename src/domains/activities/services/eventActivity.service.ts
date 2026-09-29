import {
  createEventActivity,
  findRecentEventActivitiesByResource,
  findRecentEventActivitiesForEvents,
  upsertCoalescedEventActivity,
} from "../repositories/eventActivity.repository";
import {
  ActivityActor,
  EVENT_ACTIVITY_SEVERITY_BASE,
  EventActivityEntity,
  EventActivityKind,
  EventActivityLogEntry,
  EventActivityResources,
  EventActivityScope,
} from "@app-types/features/activity/activity.types";
import { COALESCABLE_ACTIVITY_KINDS, resolveActivityMessage } from "../helpers/coalescedActivityMessage.helper";

/**
 * Chave de dedupe de sessão dentro do evento: o 1º id de recurso presente em
 * `resources` (formId/projectId/...), ou `"event"` quando o kind não tem
 * sub-recurso (ex: event-settings-updated, onde o próprio evento é "o recurso").
 */
const deriveResourceKey = (resources?: EventActivityResources): string => {
  if (!resources) return "event";
  const candidate =
    resources.formId ??
    resources.formBuilderId ??
    resources.projectId ??
    resources.disciplineId ??
    resources.evaluationId ??
    resources.reportId ??
    resources.taskId ??
    resources.resourceId;
  return candidate ?? "event";
};

export type RecordEventActivityInput = {
  eventId: string;
  kind: EventActivityKind;
  scope: EventActivityScope;
  message: string;
  entity: EventActivityEntity;
  actor?: ActivityActor;
  resources?: EventActivityResources;
};

/**
 * Persiste uma EventActivity. Severity é sempre derivada aqui — nunca aceita
 * do chamador — a partir da tabela severity-base por kind (RDN de Activity).
 * Best-effort: chamador decide se propaga ou engole falha (ver uso em
 * event.service.ts, onde é fire-and-forget para não bloquear a resposta).
 */
export const recordEventActivity = async (input: RecordEventActivityInput) => {
  const severity = EVENT_ACTIVITY_SEVERITY_BASE[input.kind] ?? "info";

  const data = {
    eventId: input.eventId,
    kind: input.kind,
    scope: input.scope,
    message: input.message,
    severity,
    entity: input.entity,
    actor: input.actor,
    resources: input.resources,
  };

  // Kinds incrementais/contínuos (autosave) coalescem numa sessão por
  // (eventId, resourceKey, kind) em vez de inserir 1 linha por escrita — ver
  // RDN "Coalescência de Atividades de Edição Contínua".
  if (COALESCABLE_ACTIVITY_KINDS.has(input.kind)) {
    return upsertCoalescedEventActivity({ ...data, resourceKey: deriveResourceKey(input.resources) });
  }

  return createEventActivity(data);
};

/**
 * Últimas atividades de um recurso, no formato de "Atividade recente" das
 * detail pages. Best-effort por natureza (mesmo espírito de recordEventActivity)
 * — chamador decide se propaga falha; hoje os 3 usos (Discipline/Project/Form)
 * deixam a exception subir, já que sem isso a leitura falha alto mesmo.
 */
export const getRecentActivityForResource = async (
  eventId: string,
  resourceField: keyof EventActivityResources,
  resourceId: string,
  limit = 10,
): Promise<EventActivityLogEntry[]> => {
  const docs = await findRecentEventActivitiesByResource(eventId, resourceField, resourceId, limit);
  return docs.map((doc) => ({
    id: String(doc._id),
    message: resolveActivityMessage(doc),
    actorName: doc.actor?.name,
    actorAvatarUrl: doc.actor?.avatarUrl ?? undefined,
    createdAt: (doc.createdAt as Date).toISOString(),
  }));
};

export interface TaskActivityLogEntry extends EventActivityLogEntry {
  eventId: string;
  kind: EventActivityKind;
  taskId?: string;
}

const TASK_ACTIVITY_KINDS: EventActivityKind[] = [
  "task-created",
  "task-completed",
  "task-updated",
  "task-blocked",
  "task-deleted",
];

/** Feed "Atividade recente" de Tasks (OverviewTasksPage → RecentTaskActivityCard), entre N eventos. */
export const getRecentTaskActivityForEvents = async (
  eventIds: string[],
  limit = 10,
): Promise<TaskActivityLogEntry[]> => {
  const docs = await findRecentEventActivitiesForEvents(eventIds, TASK_ACTIVITY_KINDS, limit);
  return docs.map((doc) => ({
    id: String(doc._id),
    message: doc.message,
    actorName: doc.actor?.name,
    actorAvatarUrl: doc.actor?.avatarUrl ?? undefined,
    createdAt: (doc.createdAt as Date).toISOString(),
    eventId: String(doc.eventId),
    kind: doc.kind,
    taskId: doc.resources?.taskId,
  }));
};
