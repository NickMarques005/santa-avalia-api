import { Types, Document } from "mongoose";

export interface IProject extends Document {
    eventId: Types.ObjectId;
    title: string;
    description: string;
    students: string[];
    evaluatorForms: Types.ObjectId[];
    createdAt: Date;
    updatedAt: Date;
}