import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { GoogleFormsIntegrationService } from "../services/googleFormsIntegration.service";

const MAX_IMPORT_BATCH = 10;

export const googleFormsIntegrationController = {
  // GET /integrations/google-forms/:formId — sessão do app + X-Google-Access-Token (curta duração, nunca persistido).
  retrieveGoogleFormById: asyncHandler(async (req: Request, res: Response) => {
    const { formId } = req.params;
    const googleAccessToken = req.headers["x-google-access-token"];
    if (!googleAccessToken || typeof googleAccessToken !== "string") {
      return handleError({ res, status: 400, error: "Token de acesso do Google ausente" });
    }
    const form = await GoogleFormsIntegrationService.importFormById(formId, googleAccessToken);
    return handleSuccess({ res, message: "Formulário do Google importado", data: form, type: "form" });
  }),

  // POST /integrations/google-forms/import — body { formIds: string[] } (ids
  // do Google, máx. MAX_IMPORT_BATCH); sessão do app + X-Google-Access-Token
  // (leitura, drive.file). Cria 1 rascunho por form.
  importFormsAsDrafts: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const googleAccessToken = req.headers["x-google-access-token"];
    if (!googleAccessToken || typeof googleAccessToken !== "string") {
      return handleError({ res, status: 400, error: "Token de acesso do Google ausente" });
    }
    const formIds: unknown = req.body?.formIds;
    if (!Array.isArray(formIds) || formIds.length === 0 || !formIds.every((id) => typeof id === "string" && id.length > 0)) {
      return handleError({ res, status: 400, error: "Informe ao menos um id de formulário do Google" });
    }
    if (formIds.length > MAX_IMPORT_BATCH) {
      return handleError({ res, status: 400, error: `Importe no máximo ${MAX_IMPORT_BATCH} formulários por vez` });
    }
    const results = await GoogleFormsIntegrationService.importFormsAsDrafts([...new Set(formIds as string[])], uid, googleAccessToken);
    return handleSuccess({ res, message: "Importação do Google Forms concluída", data: results, type: "form" });
  }),

  // POST /integrations/google-forms/export — sessão do app + X-Google-Access-Token
  // (escopo de escrita forms.body, curta duração, nunca persistido).
  exportFormsToGoogle: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const googleAccessToken = req.headers["x-google-access-token"];
    if (!googleAccessToken || typeof googleAccessToken !== "string") {
      return handleError({ res, status: 400, error: "Token de acesso do Google ausente" });
    }
    const formIds: unknown = req.body?.formIds;
    if (!Array.isArray(formIds) || formIds.length === 0 || !formIds.every((id) => typeof id === "string")) {
      return handleError({ res, status: 400, error: "Informe ao menos um id de formulário" });
    }
    const includeBanner = req.body?.includeBanner !== false;
    const results = await GoogleFormsIntegrationService.exportFormsById(formIds, uid, googleAccessToken, includeBanner);
    return handleSuccess({ res, message: "Exportação para Google Forms concluída", data: results, type: "form" });
  }),

  // POST /integrations/google-forms/export-templates — mesmo contrato de
  // exportFormsToGoogle, pra Form_Template em vez de Form.
  exportFormTemplatesToGoogle: asyncHandler(async (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const googleAccessToken = req.headers["x-google-access-token"];
    if (!googleAccessToken || typeof googleAccessToken !== "string") {
      return handleError({ res, status: 400, error: "Token de acesso do Google ausente" });
    }
    const templateIds: unknown = req.body?.templateIds;
    if (!Array.isArray(templateIds) || templateIds.length === 0 || !templateIds.every((id) => typeof id === "string")) {
      return handleError({ res, status: 400, error: "Informe ao menos um id de template" });
    }
    const includeBanner = req.body?.includeBanner !== false;
    const results = await GoogleFormsIntegrationService.exportFormTemplatesById(templateIds, uid, googleAccessToken, includeBanner);
    return handleSuccess({ res, message: "Exportação para Google Forms concluída", data: results, type: "form-template" });
  }),
};
