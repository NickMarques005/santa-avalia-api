import { WithAudit } from "@app-types/audit/audit.types";

export type FormStatus = "draft" | "published" | "archived";

export type FormQuestionType =
  | "short_text"
  | "long_text"
  | "multiple_choice"
  | "checkboxes"
  | "dropdown"
  | "linear_scale"
  | "date"
  | "time";

export interface FormQuestionScale {
  min: number;
  max: number;
  minLabel?: string;
  maxLabel?: string;
}

export interface FormQuestion {
  id: string;
  question: string;
  type: FormQuestionType;
  isRequired: boolean;
  options?: string[];
  order: number;
  scale?: FormQuestionScale;
}

export interface FormSection {
  id: string;
  title: string;
  description?: string;
  order: number;
  questions: FormQuestion[];
}

export interface FormBase {
  id: string;
  title: string;
  description?: string;
  sections: FormSection[];
  eventId: string;
  projectId: string;
  isPublished: boolean;
  publishedBy?: string | null;
  status: FormStatus;
  createdBy?: string | null;
  updatedBy?: string | null;
}

export type Form = WithAudit<FormBase>;
