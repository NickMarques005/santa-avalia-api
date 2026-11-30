import { AcademicEvent } from "./event.types";

/**
 * Contrato de payload da room `event:{id}` (broadcast-only — REST é sempre a
 * escrita). CRUD de tarefa manual (ManualTask) NÃO tem um `kind` próprio —
 * foi absorvido em `kind:"resource"` com `resourceType:"task"` (ver
 * EventResourceType abaixo), mesmo tratamento de discipline/form/project/
 * form_assignment/session. `kind:"task"` (ver EventMainTaskSocketPayload no
 * fim do arquivo) é outra coisa: marcos automáticos de progresso do evento
 * (EventMainTask), família separada, sem relação com ManualTask.
 *
 * Idempotência no cliente: comparar `updatedAt` contra o cache local e
 * descartar se igual ou mais antigo. `updatedById` é só para apresentação.
 */
export interface EventInfoUpdatedSocketPayload {
  kind: "info";
  eventId: string;
  updatedAt: string;
  updatedById: string;
  event: AcademicEvent;
}

/**
 * Contrato único de subtypes de ciclo de vida (Fase 1.B do plano do ciclo de vida) — o front
 * espelha esta lista em `event.update.types.ts`. `started`/`closed` (encerrado) já são emitidos pelo
 * processador do agendador; `completed` (concluído: encerrado + tarefas principais 100%) é a promoção automática; `cancelled`/`extended`/`rescheduled` ficam declarados para os
 * controles manuais das Fases 2–3 (o contrato não muda de novo).
 */
export type EventLifecycleSubType =
  | "archived"
  | "unarchived"
  | "deleted"
  | "published"
  | "unpublished"
  | "started"
  | "closed"
  | "completed"
  | "cancelled"
  | "reopened"
  | "extended"
  | "rescheduled"
  | "results_published"
  | "results_unpublished";

/** Agenda devolvida junto do evento em `publish` (campo `meta` da resposta). */
export interface EventPublishSchedule {
  scheduledStartAt: string;
  scheduledEndAt: string;
  /** true quando o início já passou: o job de start roda imediatamente. */
  startsImmediately: boolean;
}

/**
 * `event` ausente quando subType === "deleted" — o front redireciona pra fora
 * do evento nesse caso, não precisa do documento atualizado.
 */
export interface EventLifecycleSocketPayload {
  kind: "lifecycle";
  subType: EventLifecycleSubType;
  eventId: string;
  updatedAt: string;
  updatedById: string;
  event?: AcademicEvent;
  /** Só em `published`: agenda criada (início/fim) para o front mostrar sem refetch. */
  schedule?: EventPublishSchedule;
}

/**
 * `groups` lista as chaves de topo de EventSettings efetivamente enviadas no
 * PATCH (ex: ["registration", "notifications"]) — permite ao frontend
 * invalidar/atualizar só o que mudou, sem re-renderizar os 10 grupos.
 */
export interface EventSettingsUpdatedSocketPayload {
  kind: "settings";
  eventId: string;
  updatedAt: string;
  updatedById: string;
  groups: string[];
  event: AcademicEvent;
}

export type EventMemberSubType =
  | "entry_request_created"
  | "entry_request_resolved"
  | "entry_invite_sent"
  | "entry_invite_resolved"
  | "member_added"
  | "member_removed"
  | "organizer_assigned"
  | "organizer_unassigned";

/**
 * `memberId`/`invitationId` — presentes conforme o subType, suficientes pra
 * invalidação seletiva sem mandar a lista inteira de membros a cada evento.
 */
export interface EventMemberSocketPayload {
  kind: "member";
  subType: EventMemberSubType;
  eventId: string;
  updatedAt: string;
  updatedById: string;
  memberId?: string;
  invitationId?: string;
  event?: AcademicEvent;
}

/**
 * `kind: "resource"` cobre CRUD (e ciclo de vida) de projetos, disciplinas,
 * formulários, form-assignments e sessões do evento — Tarefa 3 / RDN
 * Sessões do Evento. Publicação de recurso usa o mesmo kind com sub-tipo
 * próprio (não é "lifecycle", que é reservado para status do evento em si).
 */
export type EventResourceType =
  | "discipline"
  | "form"
  | "project"
  | "form_assignment"
  | "session"
  | "task"
  | "evaluation";

export type EventResourceSubType =
  | "discipline_created"
  | "discipline_updated"
  | "discipline_deleted"
  | "form_created"
  | "form_updated"
  | "form_deleted"
  | "form_published"
  | "form_unpublished"
  | "form_archived"
  | "form_restored"
  // Revisão do form publicado (PLANO_REVISAO_FORM_EM_ANDAMENTO).
  | "form_revision_opened"
  | "form_revision_draft_updated"
  | "form_revision_discarded"
  | "form_revised"
  | "project_created"
  | "project_updated"
  | "project_deleted"
  | "project_published"
  | "project_unpublished"
  | "project_archived"
  | "project_unarchived"
  | "project_status_changed"
  | "form_assignment_created"
  | "form_assignment_updated"
  | "form_assignment_deleted"
  | "session_updated"
  | "session_assignment_changed"
  | "sessions_regenerated"
  | "task_created"
  | "task_updated"
  | "task_status_changed"
  | "task_completed"
  | "task_deleted"
  | "task_assigned"
  | "evaluation_answers_saved"
  | "evaluation_submitted"
  | "evaluation_locked"
  | "evaluation_unlocked"
  | "evaluation_reopened"
  | "evaluation_discarded"
  | "evaluation_discard_restored"
  | "evaluation_no_show"
  | "evaluation_no_show_undone"
  | "evaluation_claimed"
  | "evaluation_released"
  // Nota recalculada por uma revisão do formulário.
  | "evaluation_rescored"
  | "evaluation_timer_updated";

/**
 * `resourceId` é o id da entidade afetada (disciplina/form/projeto/etc);
 * `data` carrega o documento atualizado quando fizer sentido (ausente em
 * `*_deleted`, onde o frontend só precisa invalidar/remover pelo id).
 */
export interface EventResourceSocketPayload {
  kind: "resource";
  subType: EventResourceSubType;
  resourceType: EventResourceType;
  resourceId: string;
  eventId: string;
  updatedAt: string;
  updatedById: string;
  data?: unknown;
}

/**
 * `kind: "task"` — conquistas do checklist automático de progresso do evento
 * (EventMainTask, `eventMainTasks.service.ts`): marco individual concluído
 * ou fase inteira concluída. Sem relação com ManualTask/`resourceType:"task"`
 * acima. Emitido por `emitEventMainTaskSocket.helper.ts`, sempre a partir de
 * `checkAndNotifyMainTaskProgress` (fire-and-forget, idempotente via
 * `Academic_Event.completedMainTasks`/`completedMainPhases`).
 */
export type EventMainTaskSocketSubType = "main_task_completed" | "main_task_phase_completed";

export type EventMainTaskSocketData =
  | { key: string } // EventMainTaskKey — string aqui pra não acoplar este tipo a eventMainTask.types
  | { phase: number; nextPhase: number | null };

export interface EventMainTaskSocketPayload {
  kind: "task";
  subType: EventMainTaskSocketSubType;
  eventId: string;
  updatedAt: string;
  updatedById: string;
  data: EventMainTaskSocketData;
}
