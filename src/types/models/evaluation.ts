import { Types, Document } from "mongoose";

export interface IEvaluation extends Document {
    projectId: Types.ObjectId;
    evaluatorId: Types.ObjectId;
    comment: string;
    createdAt: Date;
    updatedAt: Date;
}