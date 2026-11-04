import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";
import { WithAudit } from "@app-types/audit/audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

/**
 * Tipagem genérica para templates (usada por diversos templates).
 * "report": templates de relatório (domains/templates/report) — receita de
 * geração (tipo, formato, peças, agrupamento, aparência), nunca ligada a evento.
 */
export type TemplateType = "discipline" | "form" | "report";

/**
 * personal → só o ownerId vê/aplica
 * shared   → qualquer usuário vê/aplica (dono continua sendo quem criou)
 * global   → promovido por admin, único nível que exige ação de administrador
 */
export type TemplateVisibility = "personal" | "shared" | "global";

interface GeneralTemplateFieldsBase {
  id: string;
  templateType: TemplateType;
  ownerId?: string | null;
  visibility: TemplateVisibility;
  /** default false — sem UI de gestão nesta fase, só armazenado/devolvido. */
  isEditableByOthers?: boolean;
  tags?: string[];
  usageCount: number;
  lastUsedAt?: string | null;
}

/**
 * Campos realmente comuns entre TemplateDiscipline e FormTemplate — RDN de
 * Templates, seção 4.1. Conteúdo específico de cada tipo (name/title,
 * description, etc.) fica nos tipos que compõem com este.
 */
export type GeneralTemplate = WithAudit<WithLifecycle<GeneralTemplateFieldsBase>>;

export type TemplateDiscipline = GeneralTemplate & {
  templateType: "discipline";
  name: string;
  description?: string;
  avatarUrl?: string | null;
  academicResponsibles?: AcademicResponsible[];
};
