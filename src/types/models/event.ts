import { Types, Document } from "mongoose";

export interface IEvent extends Document {
    title: string;
    description: string;
    date: Date;
    time: string;
    createdBy: Types.ObjectId;
    projects: Types.ObjectId[];
    createdAt: Date;
    updatedAt: Date;
}