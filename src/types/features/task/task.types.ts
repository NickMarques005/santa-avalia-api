import { WithAudit } from "@app-types/audit/audit.types";
import { WithSoftDelete } from "@app-types/lifecycle/lifecycle.types";
import { ActivityActor } from "@app-types/features/activity/activity.types";

export type TaskStatus = "todo" | "in_progress" | "blocked" | "done" | "cancelled";
export type TaskPriority = "low" | "medium" | "high" | "critical";
export type TaskScope = "personal" | "event" | "project";
export type TaskRelatedType = "event" | "project" | "form" | "form-builder" | "evaluation" | "report";

export interface TaskRelated {
  type: TaskRelatedType;
  id: string;
  label?: string | null;
}

export interface TaskChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

/** Espelha ManualTask do frontend (src/features/tasks/types/task.types.ts) — ver RDN de sincronização. */
export interface TaskBase {
  id: string;
  title: string;
  description?: string;
  checklist?: TaskChecklistItem[];
  status: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  scope: TaskScope;
  eventId?: string;
  projectId?: string;
  /** Rótulo compacto do evento — computado na leitura para exibição em listas (não persistido). */
  event?: { id: string; label: string; avatarUrl?: string | null };
  related?: TaskRelated | null;
  assignedBy?: ActivityActor;
  /** Conclusão coletiva — qualquer um pode concluir por todos (ver RDN de Tasks). */
  assignees?: ActivityActor[];
  /** Audit-only — nunca exibir como "concluído por X" em UI primária. */
  confirmedBy?: ActivityActor;
}

export type Task = WithAudit<WithSoftDelete<TaskBase>>;

/** Projeção leve para dashboards (GET /tasks/assigned) — `completed` sempre computado no backend. */
export interface AssignedTaskItemData {
  id: string;
  title: string;
  dueDate?: string | null;
  priority?: TaskPriority;
  status: TaskStatus;
  completed: boolean;
}

export interface CompletionHistoryPoint {
  label: string;
  value: number;
}

/** Ver RDN de sincronização §8 — heurísticas de "primeira versão", a confirmar com produto. */
export interface TasksOverviewSummary {
  pendingCount: number;
  criticalCount: number;
  dueTodayCount: number;
  newTasksCount: number;
  upcomingDueCount: number;
  overdueCount: number;
  completionRate: number;
  completionDeltaPct: number;
  completionHistory: CompletionHistoryPoint[];
}

export type TaskPendingSeverity = "critical" | "warning" | "neutral";

export interface EventWithPendingTasks {
  id: string;
  name: string;
  avatarUrl?: string | null;
  dateRangeLabel: string;
  projectCount: number;
  pendingTasksCount: number;
  severity: TaskPendingSeverity;
}
