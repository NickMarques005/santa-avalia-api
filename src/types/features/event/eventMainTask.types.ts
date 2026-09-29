export type EventMainTaskKey =
  | "basic_info"
  | "members"
  | "resources"
  | "forms"
  | "evaluations"
  | "published"
  | "responses"
  | "closed"
  | "report";

export interface EventProgressData {
  taskStatuses: Partial<Record<EventMainTaskKey, boolean>>;
  progress: number; // 0-100, linear (doneCount / 9), nunca por fase
}
