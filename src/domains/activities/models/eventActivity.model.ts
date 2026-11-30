import mongoose, { Schema, Model } from "mongoose";
import { EventActivityDocument } from "@domains/activities/models/eventActivity.model.types";

const ActivityActorSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    username: { type: String, default: null },
    avatarUrl: { type: String, default: null },
  },
  { _id: false }
);

const EventActivityEntitySchema = new Schema(
  {
    type: { type: String, required: true },
    label: { type: String, default: null },
    avatarUrl: { type: String, default: null },
  },
  { _id: false }
);

const EventActivityResourcesSchema = new Schema(
  {
    projectId: { type: String, default: null },
    evaluationId: { type: String, default: null },
    disciplineId: { type: String, default: null },
    reportId: { type: String, default: null },
    formId: { type: String, default: null },
    formBuilderId: { type: String, default: null },
    resourceId: { type: String, default: null },
    taskId: { type: String, default: null },
  },
  { _id: false }
);

// EventActivity é um fato histórico imutável — sem lifecycle/audit plugins.
const EventActivitySchema = new Schema<EventActivityDocument>(
  {
    message: { type: String, required: true },
    actor: { type: ActivityActorSchema, default: null },
    severity: {
      type: String,
      enum: ["info", "warning", "critical"],
      required: true,
    },
    entity: { type: EventActivityEntitySchema, required: true },
    activityType: { type: String, enum: ["event"], required: true, default: "event" },
    kind: { type: String, required: true },
    scope: { type: String, required: true },
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
    resources: { type: EventActivityResourcesSchema, default: null },
    // Coalescência de sessões de edição contínua — só usados pelos
    // kinds incrementais; demais kinds mantêm esses campos ausentes.
    resourceKey: { type: String, default: null },
    sessionStartedAt: { type: Date, default: null },
    sessionExpiresAt: { type: Date, default: null },
    occurrenceCount: { type: Number, default: 1 },
    contributors: { type: [ActivityActorSchema], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

EventActivitySchema.index({ eventId: 1, createdAt: -1 });
EventActivitySchema.index({ eventId: 1, scope: 1 });
// Sustenta a busca de "sessão aberta" (mesmo eventId+kind+recurso, ainda
// dentro da janela) no upsert atômico de recordEventActivity.
EventActivitySchema.index({ eventId: 1, kind: 1, resourceKey: 1, sessionExpiresAt: 1 });

export const EventActivityModel: Model<EventActivityDocument> =
  mongoose.model<EventActivityDocument>("Event_Activity", EventActivitySchema);
