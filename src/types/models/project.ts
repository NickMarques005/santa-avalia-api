import { Types, Document } from "mongoose";

export interface IProjectGroupMember {
    _id: string;
    name: string;
    email: string;
    avatar?: string;
}

export interface IProject extends Document {
    name: string;
    description?: string;
    groupMembers: IProjectGroupMember[];
    eventId: Types.ObjectId;
    disciplineIds: Types.ObjectId[];
    formId?: Types.ObjectId;
    grade?: string;
    createdAt: Date;
    updatedAt: Date;
}
