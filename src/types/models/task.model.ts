import { Types } from "mongoose";
import { AuditableDocument } from "./audit.types";
import { WithSoftDelete } from "@app-types/lifecycle/lifecycle.types";

export type TaskStatus = "todo" | "in_progress" | "blocked" | "done" | "cancelled";
export type TaskPriority = "low" | "medium" | "high" | "critical";
export type TaskScope = "personal" | "event" | "project";
export type TaskRelatedType = "event" | "project" | "form" | "form-builder" | "evaluation" | "report";

export interface ITaskRelated {
  type: TaskRelatedType;
  id: string;
  label?: string | null;
}

export interface ITaskChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

/**
 * Campos persistidos para uma Task (tarefa manual — ver RDN de Tasks).
 * Distinto de EventMainTask (checklist fixo de evento, 100% client-side hoje).
 */
export interface ITask {
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority?: TaskPriority | null;
  dueDate?: Date | null;
  /**
   * Quando o lembrete de prazo foi enviado (claim atômico em `sendTaskDueReminder`) — é o que impede aviso duplicado
   * e o que permite ao varredor reconstruir lembretes se o Redis perder o job. Zerado ao mudar o prazo.
   */
  dueReminderSentAt?: Date | null;

  // scope/eventId/projectId são imutáveis após criação (ver task.service.ts)
  scope: TaskScope;
  eventId?: Types.ObjectId | null;
  projectId?: Types.ObjectId | null;

  // refs vivas (não snapshots) — formatadas como ActivityActor na saída da API
  assignees: Types.ObjectId[];
  assignedBy?: Types.ObjectId | null;
  /** Audit-only: quem executou a última mudança de status. Nunca exibir como "concluído por X". */
  confirmedBy?: Types.ObjectId | null;

  related?: ITaskRelated | null;
  checklist?: ITaskChecklistItem[];
}

export type TaskDocument = AuditableDocument<WithSoftDelete<ITask>>;
