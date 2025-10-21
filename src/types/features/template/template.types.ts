/**
 * Tipagem genérica para templates (usada por diversos templates)
 */
export type TemplateType = "discipline" | "form" | "report";

export interface GeneralTemplate {
  id?: string; // id do template
  name: string;
  description?: string;
  templateType: TemplateType;
  payloadSchema?: Record<string, any>; // payload arbitrário do template
  tags?: string[]; // tags/metadata úteis para consulta
  usageCount?: number; // contagem de uso
  version?: number; // versionamento
  metadata?: Record<string, any>; // qualquer dado extra
  createdAt?: string; // data de criação
  updatedAt?: string; // data de atualização
  createdBy?: string; // id do usuário
  updatedBy?: string; // id do usuário
}

export type TemplateDiscipline = GeneralTemplate & { templateType: "discipline" };