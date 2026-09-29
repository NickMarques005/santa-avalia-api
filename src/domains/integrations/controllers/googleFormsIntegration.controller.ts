import { Request, Response } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError, handleSuccess } from "@utils/handlers/response/responseHandler";
import { GoogleFormsIntegrationService } from "../services/googleFormsIntegration.service";

export const googleFormsIntegrationController = {
  // GET /integrations/google-forms/:formId — sessão do app + X-Google-Access-Token (curta duração, nunca persistido).
  retrieveGoogleFormById: asyncHandler(async (req: Request, res: Response) => {
    try {
      const { formId } = req.params;
      const googleAccessToken = req.headers["x-google-access-token"];
      if (!googleAccessToken || typeof googleAccessToken !== "string") {
        return handleError({ res, status: 400, error: "Token de acesso do Google ausente" });
      }
      const form = await GoogleFormsIntegrationService.importFormById(formId, googleAccessToken);
      return handleSuccess({ res, message: "Formulário do Google importado", data: form, type: "form" });
    } catch (err: any) {
      console.error("[GoogleFormsIntegration] Erro ao importar formulário", {
        formId: req.params.formId,
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
        stack: err.stack,
      });
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao importar formulário do Google",
        code: err.code,
      });
    }
  }),

  // POST /integrations/google-forms/export — sessão do app + X-Google-Access-Token
  // (escopo de escrita forms.body, curta duração, nunca persistido).
  exportFormsToGoogle: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const googleAccessToken = req.headers["x-google-access-token"];
      if (!googleAccessToken || typeof googleAccessToken !== "string") {
        return handleError({ res, status: 400, error: "Token de acesso do Google ausente" });
      }
      const formIds: unknown = req.body?.formIds;
      if (!Array.isArray(formIds) || formIds.length === 0 || !formIds.every((id) => typeof id === "string")) {
        return handleError({ res, status: 400, error: "Informe ao menos um id de formulário" });
      }
      const results = await GoogleFormsIntegrationService.exportFormsById(formIds, uid, googleAccessToken);
      return handleSuccess({ res, message: "Exportação para Google Forms concluída", data: results, type: "form" });
    } catch (err: any) {
      console.error("[GoogleFormsIntegration] Erro ao exportar formulários", {
        formIds: req.body?.formIds,
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
        stack: err.stack,
      });
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao exportar formulários para o Google",
        code: err.code,
      });
    }
  }),

  // POST /integrations/google-forms/export-templates — mesmo contrato de
  // exportFormsToGoogle, pra Form_Template em vez de Form.
  exportFormTemplatesToGoogle: asyncHandler(async (req: Request, res: Response) => {
    try {
      const uid = req.user!.uid;
      const googleAccessToken = req.headers["x-google-access-token"];
      if (!googleAccessToken || typeof googleAccessToken !== "string") {
        return handleError({ res, status: 400, error: "Token de acesso do Google ausente" });
      }
      const templateIds: unknown = req.body?.templateIds;
      if (!Array.isArray(templateIds) || templateIds.length === 0 || !templateIds.every((id) => typeof id === "string")) {
        return handleError({ res, status: 400, error: "Informe ao menos um id de template" });
      }
      const results = await GoogleFormsIntegrationService.exportFormTemplatesById(templateIds, uid, googleAccessToken);
      return handleSuccess({ res, message: "Exportação para Google Forms concluída", data: results, type: "form-template" });
    } catch (err: any) {
      console.error("[GoogleFormsIntegration] Erro ao exportar templates de formulário", {
        templateIds: req.body?.templateIds,
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
        stack: err.stack,
      });
      return handleError({
        res,
        status: err.statusCode || 500,
        error: err.message || "Erro ao exportar templates para o Google",
        code: err.code,
      });
    }
  }),
};
