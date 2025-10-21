import { Types } from "mongoose";
import { WithDocument } from "./generic.model.types";

export type FormStatus = "draft" | "published" | "archived";

export interface IForm {
    title: string;
    description?: string;
    sections: IFormSection[];
    createdBy: Types.ObjectId;
    updatedBy?: Types.ObjectId;
    eventId: Types.ObjectId;
    projectId: Types.ObjectId;
    isPublished: boolean;
    publishedBy?: Types.ObjectId;
    status: FormStatus;
    createdAt: Date;
    updatedAt: Date;
}

export type FormQuestionType =
    | "short_text"
    | "long_text"
    | "multiple_choice"
    | "checkboxes"
    | "dropdown"
    | "linear_scale"
    | "date"
    | "time";

export interface IFormQuestion {
    id: string;
    question: string;
    type: FormQuestionType;
    isRequired: boolean;
    options?: string[];
    order: number;
    scale?: {
        min: number;
        max: number;
        minLabel?: string;
        maxLabel?: string;
    };
}

export interface IFormSection {
    id: string;
    title: string;
    description?: string;
    order: number;
    questions: IFormQuestion[];
}

export type FormDocument = WithDocument<IForm>;

