import { Schema, model } from "mongoose";
import { IEvent } from "@app-types/models/event";

const eventSchema = new Schema<IEvent>(
    {
        name: { type: String, required: true },
        description: { type: String },
        startDate: { type: Date, required: true },
        endDate: { type: Date, required: true },
        location: { type: String },
        image: { type: String },
        members: [{ type: Schema.Types.ObjectId, ref: "User" }],
        disciplines: [{ type: Schema.Types.ObjectId, ref: "Discipline" }],
        projectIds: [{ type: Schema.Types.ObjectId, ref: "Project" }],
        isPublished: { type: Boolean, default: false },
        status: {
            type: String,
            enum: ["upcoming", "in_progress", "completed"],
            default: "upcoming",
        },
    },
    { timestamps: true }
);

export const EventModel = model<IEvent>("Event", eventSchema);
