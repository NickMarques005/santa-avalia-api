import { TemplateType } from "@app-types/features/template/template.types";
import { AuditableDocument } from "./audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

export interface ITemplateDiscipline {
  name: string;
  description?: string | null;
  templateType: TemplateType; // "discipline" | "form" | "report"
  payloadSchema?: Record<string, any>; // payload do template
  tags?: string[];
  usageCount?: number;
  version?: number;
  metadata?: Record<string, any> | null;
}

export type TemplateDisciplineDocument = AuditableDocument<WithLifecycle<ITemplateDiscipline>>;