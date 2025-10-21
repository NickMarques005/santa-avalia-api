import { Types, Document } from "mongoose";
import { WithDocument } from "./generic.model.types";

export interface IEvaluation extends Document {
    projectId: Types.ObjectId;
    evaluatorId: Types.ObjectId;
    comment: string;
    createdAt: Date;
    updatedAt: Date;
}

export type EvaluationDocument = WithDocument<IEvaluation>;