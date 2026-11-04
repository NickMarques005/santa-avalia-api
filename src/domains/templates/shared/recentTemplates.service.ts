import { FormTemplateService } from "@domains/templates/form/services/form-template.service";
import { TemplateDisciplineService } from "@domains/templates/discipline/services/template-discipline.service";
import { ReportTemplateService } from "@domains/templates/report/services/report-template.service";
import { FormTemplate } from "@app-types/features/formTemplate/formTemplate.types";
import { TemplateDiscipline } from "@app-types/features/template/template.types";
import { ReportTemplate } from "@app-types/features/reportTemplate/reportTemplate.types";

export type RecentTemplateItem =
  | { templateType: "form"; template: FormTemplate }
  | { templateType: "discipline"; template: TemplateDiscipline }
  | { templateType: "report"; template: ReportTemplate };

const MAX_RECENT_TEMPLATES = 25;

/**
 * "Usados recentemente" (topo da biblioteca de templates) — combina
 * FormTemplate, TemplateDiscipline e ReportTemplate num único feed ordenado por
 * `lastUsedAt`. Escopo é GLOBAL do template (decisão de produto): reflete a
 * última vez que QUALQUER usuário com acesso aplicou aquele template, não
 * um histórico por usuário — `lastUsedAt` já é o campo que
 * incrementUsageService atualiza a cada aplicação, sem tabela nova.
 *
 * Busca até `limit` candidatos de cada tipo (visibilidade de cada um
 * resolvida pelo próprio service — mesma regra de listTemplatesService/
 * listFormTemplatesService), mescla os dois e corta no `limit` final —
 * nunca mais que `limit` no total, mesmo que um tipo domine o resultado.
 */
export const listRecentTemplatesService = async ({
  requesterId,
  isAdmin = false,
  limit = MAX_RECENT_TEMPLATES,
}: {
  requesterId?: string | null;
  isAdmin?: boolean;
  limit?: number;
}): Promise<RecentTemplateItem[]> => {
  const safeLimit = Math.min(MAX_RECENT_TEMPLATES, Math.max(1, limit));

  const [forms, disciplines, reports] = await Promise.all([
    FormTemplateService.listRecentlyUsedFormTemplatesService({ requesterId, isAdmin, limit: safeLimit }),
    TemplateDisciplineService.listRecentlyUsedTemplatesService({ requesterId, isAdmin, limit: safeLimit }),
    ReportTemplateService.listRecentlyUsedReportTemplatesService({ requesterId, isAdmin, limit: safeLimit }),
  ]);

  const merged: RecentTemplateItem[] = [
    ...forms.map((template) => ({ templateType: "form" as const, template })),
    ...disciplines.map((template) => ({ templateType: "discipline" as const, template })),
    ...reports.map((template) => ({ templateType: "report" as const, template })),
  ];

  merged.sort((a, b) => {
    const aTime = a.template.lastUsedAt ? new Date(a.template.lastUsedAt).getTime() : 0;
    const bTime = b.template.lastUsedAt ? new Date(b.template.lastUsedAt).getTime() : 0;
    return bTime - aTime;
  });

  return merged.slice(0, safeLimit);
};

export const RecentTemplatesService = {
  listRecentTemplatesService,
};
