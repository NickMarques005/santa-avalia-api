import mongoose, { Schema, Model } from "mongoose";
import { EventScheduleDocument } from "@app-types/models/event.model.types";

/**
 * Schema para EventSchedule (ocorrência agendada)
 * - startsAt/endsAt como Date (UTC)
 * - slotSnapshot/meta como Mixed para flexibilidade
 */
const EventScheduleSchema = new Schema<EventScheduleDocument>(
  {
    eventId: {
      type: Schema.Types.ObjectId,
      ref: "Academic_Event",
      required: true,
      index: true,
    },
    slotId: { type: String, default: null, index: true },
    slotSnapshot: { type: Schema.Types.Mixed, default: null }, // denormalização leve do slot
    startsAt: { type: Date, required: true, index: true },
    endsAt: { type: Date, required: true },

    timezone: { type: String, default: null }, // IANA timezone (informacional)

    status: {
      type: String,
      enum: ["scheduled", "started", "completed", "cancelled", "failed"],
      default: "scheduled",
      index: true,
    },

    meta: { type: Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: true,
    collection: "event_schedules",
  }
);

/* índices compostos úteis */
EventScheduleSchema.index({ eventId: 1, startsAt: 1, status: 1 });
EventScheduleSchema.index({ slotId: 1, startsAt: 1 });

/* export */
export const EventScheduleModel: Model<EventScheduleDocument> =
  mongoose.model<EventScheduleDocument>("Event_Schedule", EventScheduleSchema);

export default EventScheduleModel;
