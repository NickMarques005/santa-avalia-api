import mongoose, { Schema } from 'mongoose';
import { IEventSchedule } from '@app-types/models/event';

const EventScheduleSchema = new Schema<IEventSchedule>(
    {
        eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
        scheduledFor: { type: Date, required: true },
        status: {
            type: String,
            enum: ['scheduled', 'started', 'completed', 'failed'],
            default: 'scheduled'
        },
        triggerExecuted: { type: Boolean, default: false },
    },
    {
        timestamps: true,
    }
);

export const EventSchedule = mongoose.model<IEventSchedule>(
    'EventSchedule',
    EventScheduleSchema
);
