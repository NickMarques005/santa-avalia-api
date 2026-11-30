import { Types } from "mongoose";
import { TemplateType, TemplateVisibility } from "@app-types/features/template/template.types";
import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";
import { AuditableDocument } from "../../../../types/mongoose/auditableDocument.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

/**
 * Campos do plugin generalTemplatePlugin — compartilhados por
 * ITemplateDiscipline e IFormTemplate.
 */
export interface IGeneralTemplateFields {
  ownerId?: Types.ObjectId | null;
  visibility: TemplateVisibility;
  isEditableByOthers?: boolean;
  tags?: string[];
  usageCount: number;
  lastUsedAt?: Date | string | null;
}

export interface ITemplateDiscipline extends IGeneralTemplateFields {
  name: string;
  description?: string | null;
  templateType: TemplateType; // fixo "discipline" neste model
  avatarUrl?: string | null;
  academicResponsibles?: AcademicResponsible[];
}

export type TemplateDisciplineDocument = AuditableDocument<WithLifecycle<ITemplateDiscipline>>;
