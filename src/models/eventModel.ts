import { Schema, model } from "mongoose";
import { IEvent } from "../types/models/event";

const EventSchema = new Schema<IEvent>(
    {
        title: { type: String, required: true },
        description: { type: String },
        date: { type: Date, required: true },
        time: { type: String, required: true },
        createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
        projects: [{ type: Schema.Types.ObjectId, ref: "Project" }],
    },
    { timestamps: true }
);

export const EventModel = model<IEvent>("Event", EventSchema);