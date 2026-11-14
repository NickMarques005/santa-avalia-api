import { Router } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { rateLimitMiddleware } from "@middlewares/rateLimit.middleware";
import { optionalAuthMiddleware } from "@middlewares/optionalAuth.middleware";
import { SubmitEvaluationDto, UpdateEvaluationAnswersDto } from "@domains/evaluations/dtos/evaluation.dto";
import {
    getExternalFormVideoUrlService,
    getExternalInviteOverviewService,
    getExternalTargetService,
    saveExternalDraftService,
    submitExternalEvaluationService,
} from "@domains/externalEvaluators/services/externalEvaluationPublic.service";

/**
 * Magic link do avaliador externo (X3) — público, SEM auth: o token da URL é a credencial. O front abre
 * `/avaliar/:token` e chama estas rotas. Token inválido/revogado/vencido = 404 genérico; 10 falhas/IP/hora = 429
 * (no serviço). O limite "public" por IP cobre o tráfego normal (lista + autosave). `optionalAuthMiddleware` só
 * identifica quem está logado: se o e-mail do convite tem conta, o serviço exige ESSA conta (PLANO_CONVITE_AVALIACAO_V2).
 */
const evaluationPublicRouter = Router();
evaluationPublicRouter.use(rateLimitMiddleware("public", "ip"));
evaluationPublicRouter.use(optionalAuthMiddleware);

const ipOf = (req: { ip?: string }) => req.ip ?? "unknown";
const uidOf = (req: unknown): string | null => (req as { user?: { uid?: string } }).user?.uid ?? null;
const TARGET = "/:token/targets/:projectId/:formId";

evaluationPublicRouter.get(
    "/:token",
    asyncHandler(async (req, res) => {
        const data = await getExternalInviteOverviewService(req.params.token, ipOf(req), uidOf(req));
        return handleSuccess({ res, data, type: "external-evaluation" });
    }),
);

evaluationPublicRouter.get(
    TARGET,
    asyncHandler(async (req, res) => {
        const { token, projectId, formId } = req.params;
        const data = await getExternalTargetService(token, ipOf(req), projectId, formId, uidOf(req));
        return handleSuccess({ res, data, type: "external-evaluation" });
    }),
);

evaluationPublicRouter.patch(
    TARGET,
    asyncHandler(async (req, res) => {
        const { token, projectId, formId } = req.params;
        const data = await saveExternalDraftService(token, ipOf(req), projectId, formId, UpdateEvaluationAnswersDto.parse(req.body), uidOf(req));
        return handleSuccess({ res, message: "Respostas salvas", data, type: "external-evaluation" });
    }),
);

evaluationPublicRouter.patch(
    `${TARGET}/submit`,
    asyncHandler(async (req, res) => {
        const { token, projectId, formId } = req.params;
        const data = await submitExternalEvaluationService(token, ipOf(req), projectId, formId, SubmitEvaluationDto.parse(req.body), uidOf(req));
        return handleSuccess({ res, message: "Avaliação enviada", data, type: "external-evaluation" });
    }),
);

evaluationPublicRouter.get(
    `${TARGET}/form-videos/:videoFile/url`,
    asyncHandler(async (req, res) => {
        const { token, projectId, formId, videoFile } = req.params;
        const data = await getExternalFormVideoUrlService(token, ipOf(req), projectId, formId, videoFile, uidOf(req));
        return handleSuccess({ res, data, type: "external-evaluation" });
    }),
);

export default evaluationPublicRouter;
