import { batchUpdateGoogleForm, createGoogleForm, fetchGoogleForm } from "@resources/googleForms/googleFormsClient";
import { FormService } from "@domains/forms/services/form.services";
import { FormTemplateService } from "@domains/templates/form/services/form-template.service";
import { mapFormToGoogleForm, mapGoogleFormToForm } from "../helpers/googleFormsMapper.helper";
import { GoogleFormExportResult, GoogleFormImportResult } from "../types/googleFormsIntegration.local.types";

export const GoogleFormsIntegrationService = {
  // Não persiste no Mongo — objeto efêmero só pra alimentar a seleção no frontend.
  importFormById: async (formId: string, googleAccessToken: string): Promise<GoogleFormImportResult> => {
    const raw = await fetchGoogleForm(formId, googleAccessToken);
    return mapGoogleFormToForm(raw);
  },

  /**
   * Exporta N forms próprios pra Google Forms reais. Tolerante por form: se
   * 1 falhar (token expirado no meio do lote, form removido etc.) os demais
   * seguem normalmente — nunca aborta o lote inteiro (mesmo princípio já
   * usado na importação).
   */
  exportFormsById: async (
    formIds: string[],
    uid: string,
    googleAccessToken: string
  ): Promise<GoogleFormExportResult[]> => {
    const items = await FormService.listFormItemsForImportService(formIds, uid);
    const byId = new Map(items.map((item) => [item.id, item]));

    const results: GoogleFormExportResult[] = [];
    for (const formId of formIds) {
      const item = byId.get(formId);
      if (!item) {
        results.push({ formId, title: formId, success: false, error: "Formulário não encontrado ou sem acesso" });
        continue;
      }

      try {
        const plan = mapFormToGoogleForm(item);
        const created = await createGoogleForm(plan.title, plan.documentTitle, googleAccessToken);
        await batchUpdateGoogleForm(created.formId, plan.requests, googleAccessToken);
        results.push({
          formId: item.id,
          title: item.title,
          success: true,
          editUri: created.editUri,
          responderUri: created.responderUri,
          warnings: plan.warnings,
        });
      } catch (err: any) {
        console.error("[GoogleFormsIntegration] Erro ao exportar formulário", {
          formId: item.id,
          message: err.message,
        });
        results.push({ formId: item.id, title: item.title, success: false, error: err.message || "Erro ao exportar" });
      }
    }

    return results;
  },

  /**
   * Mesma lógica de exportFormsById, mas pra Form_Template — reaproveita
   * mapFormToGoogleForm/createGoogleForm/batchUpdateGoogleForm sem mudança
   * (FormTemplate.sections usa o mesmo formSectionSchema de Form). Permissão
   * é a de template (view: personal só dono, shared/global qualquer um),
   * não a de form (dono ou membro do evento) — reaproveita
   * getVisibleFormTemplateService, que já resolve + formata + valida isso.
   */
  exportFormTemplatesById: async (
    templateIds: string[],
    uid: string,
    googleAccessToken: string,
  ): Promise<GoogleFormExportResult[]> => {
    const results: GoogleFormExportResult[] = [];
    for (const templateId of templateIds) {
      try {
        const template = await FormTemplateService.getVisibleFormTemplateService(templateId, uid, false);

        const plan = mapFormToGoogleForm(template);
        const created = await createGoogleForm(plan.title, plan.documentTitle, googleAccessToken);
        await batchUpdateGoogleForm(created.formId, plan.requests, googleAccessToken);
        results.push({
          formId: templateId,
          title: template.title,
          success: true,
          editUri: created.editUri,
          responderUri: created.responderUri,
          warnings: plan.warnings,
        });
      } catch (err: any) {
        console.error("[GoogleFormsIntegration] Erro ao exportar template de formulário", {
          templateId,
          message: err.message,
        });
        results.push({ formId: templateId, title: templateId, success: false, error: err.message || "Erro ao exportar" });
      }
    }

    return results;
  },
};
