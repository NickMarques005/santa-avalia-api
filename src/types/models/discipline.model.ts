import { GeneralTemplate } from "@app-types/features/template/template.types";
import { AuditableDocument } from "./audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

/**
 * Campos persistidos para uma Discipline
 */
export interface IDiscipline {
  name: string;
  description?: string | null;
  isTemplate?: boolean;
  templateId?: string | null;
  templateVersion?: number | null;
  // snapshot opcional do template (resumido) para preservar histórico
  templateSnapshot?: Partial<Pick<GeneralTemplate, "id" | "name" | "version" | "createdAt">> | null;
  eventId?: string | null;
}

export type DisciplineDocument = AuditableDocument<WithLifecycle<IDiscipline>>;