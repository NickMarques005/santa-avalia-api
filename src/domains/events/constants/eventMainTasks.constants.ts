import { EventMainTaskKey } from "@app-types/features/event/eventMainTask.types";

// Estrutura fixa das 9 chaves — nunca dado de banco. Labels/descrições/fases
// ficam só no frontend (EVENT_SETUP_TASKS); aqui só a ordem para calcular progresso.
export const EVENT_MAIN_TASK_KEYS: EventMainTaskKey[] = [
  "basic_info",
  "members",
  "resources",
  "forms",
  "evaluations",
  "published",
  "responses",
  "closed",
  "report",
];

/**
 * Espelha EVENT_SETUP_TASKS[].phase do frontend — só pra decidir "essa fase
 * acabou de fechar?" antes de emitir o socket de conquista
 * (checkAndNotifyMainTaskProgress). Não é label nem exibido em lugar
 * nenhum — a UI de fases continua 100% frontend (PHASE_LABELS etc).
 */
export const EVENT_MAIN_TASK_PHASE: Record<EventMainTaskKey, 1 | 2 | 3 | 4> = {
  basic_info: 1,
  members: 1,
  resources: 2,
  forms: 2,
  evaluations: 2,
  published: 3,
  responses: 3,
  closed: 4,
  report: 4,
};
