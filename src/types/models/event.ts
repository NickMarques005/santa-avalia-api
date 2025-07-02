import { Types, Document } from "mongoose";

export interface IEvent extends Document {
    name: string;
    description?: string;
    startDate: Date;
    endDate: Date;
    location?: string;
    image?: string;
    members: Types.ObjectId[]; // Referência para Users
    disciplines: Types.ObjectId[]; // Referência para Discipline
    projectIds: Types.ObjectId[]; // Referência para Projects
    isPublished: boolean;
    status: "upcoming" | "in_progress" | "completed";
    createdAt: Date;
    updatedAt: Date;
}

export interface IEventSchedule extends Document {
    eventId: Types.ObjectId;
    scheduledFor: Date;
    status: 'scheduled' | 'started' | 'completed' | 'failed';
    triggerExecuted: boolean;
    createdAt: Date;
    updatedAt: Date;
}