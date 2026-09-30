import { TaskDocument } from "@app-types/models/task.model";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { softDeletePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";
import mongoose, { Model, Schema } from "mongoose";

/**
 * TaskSchema — tarefas manuais (RDN de Tasks). Sem arquivamento (mesmo padrão
 * de Discipline: só soft-delete). scope/eventId/projectId são imutáveis após
 * criação (garantido em task.service.ts, não no schema).
 */

const TaskRelatedSchema = new Schema(
  {
    type: {
      type: String,
      enum: ["event", "project", "form", "form-builder", "evaluation", "report"],
      required: true,
    },
    id: { type: String, required: true },
    label: { type: String, default: null },
  },
  { _id: false },
);

const TaskChecklistItemSchema = new Schema(
  {
    id: { type: String, required: true },
    label: { type: String, required: true },
    done: { type: Boolean, default: false },
  },
  { _id: false },
);

const TaskSchema = new Schema<TaskDocument>(
  {
    title: { type: String, required: true },
    description: { type: String, default: null },
    status: {
      type: String,
      enum: ["todo", "in_progress", "blocked", "done", "cancelled"],
      default: "todo",
      required: true,
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: null,
    },
    dueDate: { type: Date, default: null },
    dueReminderSentAt: { type: Date, default: null },

    scope: { type: String, enum: ["personal", "event", "project"], required: true },
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", default: null },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", default: null },

    // refs vivas (não snapshots) — formatadas como ActivityActor na saída da API
    assignees: [{ type: Schema.Types.ObjectId, ref: "User", default: [] }],
    assignedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    // audit-only: nunca exibir como "concluído por X" (ver RDN de Tasks)
    confirmedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },

    related: { type: TaskRelatedSchema, default: null },
    checklist: { type: [TaskChecklistItemSchema], default: [] },
  },
  { timestamps: true },
);

TaskSchema.plugin(softDeletePlugin);
TaskSchema.plugin(auditPlugin);

TaskSchema.index({ createdBy: 1, scope: 1, status: 1 });
TaskSchema.index({ eventId: 1, status: 1 });
TaskSchema.index({ eventId: 1, projectId: 1 });
TaskSchema.index({ assignees: 1, status: 1 });
TaskSchema.index({ dueDate: 1 });
TaskSchema.index({ eventId: 1, dueDate: 1 });

export const TaskModel: Model<TaskDocument> = mongoose.model<TaskDocument>("Task", TaskSchema);
