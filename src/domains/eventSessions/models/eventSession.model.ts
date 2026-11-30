import { Model, Schema, model } from "mongoose";
import { EventSessionDocument } from "@domains/eventSessions/models/eventSession.model.types";

const eventSessionSchema = new Schema<EventSessionDocument>(
  {
    eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", required: true },
    slotId: { type: String, required: true },
    date: { type: String, required: true }, // "YYYY-MM-DD"
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    timezone: { type: String, default: null },
    title: { type: String, default: null },
    description: { type: String, default: null },
    location: { type: String, default: null },
    isVirtual: { type: Boolean, default: null },
    orphaned: { type: Boolean, default: false },
    // Marcadores da varredura de atividade do evento em andamento (session-started / session-completed): quem grava ganha o aviso.
    startedActivityAt: { type: Date, default: null },
    completedActivityAt: { type: Date, default: null },
  },
  { timestamps: true },
);

eventSessionSchema.index({ eventId: 1, startsAt: 1 });
// Chave de casamento usada na reconciliação ao regenerar sessões.
eventSessionSchema.index({ eventId: 1, slotId: 1, date: 1 }, { unique: true });

export const EventSessionModel: Model<EventSessionDocument> = model<EventSessionDocument>(
  "Event_Session",
  eventSessionSchema,
  "event_sessions",
);

export default EventSessionModel;
