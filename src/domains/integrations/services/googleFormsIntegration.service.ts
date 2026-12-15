import { userSafeMessage } from "@utils/errors";
import { batchUpdateGoogleForm, createGoogleForm, fetchGoogleForm } from "@resources/googleForms/googleFormsClient";
import { FormService } from "@domains/forms/services/form.service";
import { FormTemplateService } from "@domains/templates/form/services/formTemplate.service";
import { mapFormToGoogleForm, mapGoogleFormToForm } from "../helpers/googleFormsMapper.helper";
import { IFormContent, IFormSection } from "@domains/forms/models/form.model.types";
import {
  GoogleFormExportResult,
  GoogleFormImportDraftResult,
  GoogleFormImportResult,
} from "../types/googleFormsIntegration.local.types";

const DRAFT_TITLE_MAX = 200;
const DRAFT_DESCRIPTION_MAX = 2000;

/**
 * Ajusta o resultado efêmero do mapper pro que pode ser persistido num
 * rascunho: `contentUri` de imagem do Google expira (a API só garante o link
 * por tempo limitado), então imagem vira texto em vez de persistir um link
 * quebrado; a seção implícita inicial vazia (form que já começa com quebra de
 * página) é descartada.
 */
const prepareSectionsForDraft = (sections: IFormSection[]): { sections: IFormSection[]; warnings: string[] } => {
  const warnings: string[] = [];

  const cleaned = sections.map((section) => ({
    ...section,
    content: section.content.map((content): IFormContent => {
      if (content.type === "image") {
        warnings.push(`Imagem "${content.title || "sem título"}" não foi importada e virou texto`);
        return {
          id: content.id,
          order: content.order,
          type: "title-description",
          title: content.title || "Imagem do Google Forms",
          description: content.description,
          activeFeatures: [],
        };
      }
      if (content.type === "question" && content.weight?.enabled) {
        warnings.push(`Pontuação da pergunta "${content.question}" foi importada como pontos manuais`);
      }
      return content;
    }),
  }));

  const kept = cleaned.length > 1 && cleaned[0].content.length === 0 ? cleaned.slice(1) : cleaned;
  return { sections: kept.map((section, index) => ({ ...section, order: index })), warnings };
};

export const GoogleFormsIntegrationService = {
  /**
   * Importa N Google Forms como rascunhos próprios (`type:"single"`). Tolerante
   * por form, no mesmo molde da exportação: 1 falha não derruba o lote. O
   * rascunho é criado vazio e só então recebe as seções (o DTO de criação não
   * aceita estrutura); se gravar a estrutura falhar, o rascunho vazio é
   * removido pra não deixar lixo na biblioteca do usuário.
   */
  importFormsAsDrafts: async (
    googleFormIds: string[],
    uid: string,
    googleAccessToken: string,
  ): Promise<GoogleFormImportDraftResult[]> => {
    const results: GoogleFormImportDraftResult[] = [];

    for (const googleFormId of googleFormIds) {
      let createdId: string | null = null;
      try {
        const mapped = mapGoogleFormToForm(await fetchGoogleForm(googleFormId, googleAccessToken));
        const { sections, warnings } = prepareSectionsForDraft(mapped.sections);

        const created = await FormService.createFormService({
          title: mapped.title.slice(0, DRAFT_TITLE_MAX),
          description: mapped.description?.slice(0, DRAFT_DESCRIPTION_MAX),
          type: "single",
          ownerId: uid,
          createdBy: uid,
        });
        createdId = created.id;

        await FormService.updateFormService(created.id, { sections: sections as unknown as Record<string, unknown>[] }, uid);
        results.push({ googleFormId, title: created.title, success: true, formId: created.id, warnings });
      } catch (err: any) {
        console.error("[GoogleFormsIntegration] Erro ao importar formulário como rascunho", {
          googleFormId,
          message: err.message,
        });
        if (createdId) {
          await FormService.hardDeleteFormService(createdId, uid).catch((cleanupErr) =>
            console.error("[GoogleFormsIntegration] Falha ao remover rascunho incompleto", { formId: createdId, cleanupErr }),
          );
        }
        results.push({ googleFormId, title: googleFormId, success: false, error: userSafeMessage(err, "Erro ao importar") });
      }
    }

    return results;
  },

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
    googleAccessToken: string,
    includeBanner = true,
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
        const plan = mapFormToGoogleForm(item, { includeBanner });
        const created = await createGoogleForm(plan.title, plan.documentTitle, googleAccessToken);
        await batchUpdateGoogleForm(created.formId, plan.requests, googleAccessToken);
        results.push({
          formId: item.id,
          title: item.title,
          success: true,
          editUri: created.editUri,
          responderUri: created.responderUri,
          warnings: plan.warnings,
          bannerUrl: plan.bannerUrl,
        });
      } catch (err: any) {
        console.error("[GoogleFormsIntegration] Erro ao exportar formulário", {
          formId: item.id,
          message: err.message,
        });
        results.push({ formId: item.id, title: item.title, success: false, error: userSafeMessage(err, "Erro ao exportar") });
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
    includeBanner = true,
  ): Promise<GoogleFormExportResult[]> => {
    const results: GoogleFormExportResult[] = [];
    for (const templateId of templateIds) {
      try {
        const template = await FormTemplateService.getVisibleFormTemplateService(templateId, uid, false);

        const plan = mapFormToGoogleForm({ ...template, header: template.header ?? undefined }, { includeBanner });
        const created = await createGoogleForm(plan.title, plan.documentTitle, googleAccessToken);
        await batchUpdateGoogleForm(created.formId, plan.requests, googleAccessToken);
        results.push({
          formId: templateId,
          title: template.title,
          success: true,
          editUri: created.editUri,
          responderUri: created.responderUri,
          warnings: plan.warnings,
          bannerUrl: plan.bannerUrl,
        });
      } catch (err: any) {
        console.error("[GoogleFormsIntegration] Erro ao exportar template de formulário", {
          templateId,
          message: err.message,
        });
        results.push({ formId: templateId, title: templateId, success: false, error: userSafeMessage(err, "Erro ao exportar") });
      }
    }

    return results;
  },
};
