import { Router } from "express";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleSuccess } from "@utils/handlers/response/responseHandler";
import { resolvePublicReportShareService } from "@domains/reports/services/reportShare.service";

/**
 * Rota pública do magic link (RDN Relatórios §10) — sem middlewares de
 * auth. `https://app.../relatorio/{token}` (RDN) é a página do FRONTEND;
 * ela chama este endpoint pra resolver o token numa signed URL e então
 * redireciona/baixa. Resposta genérica em qualquer falha — nunca revela se
 * o token existiu (tratado dentro do service via NotFoundError uniforme).
 *
 * `?format=json` devolve `{ data: { downloadUrl } }` em vez do 302 — é o que
 * a página do frontend usa (fetch cross-origin não pode seguir o redirect até
 * o R2, e assim ela consegue mostrar erro amigável). Sem o parâmetro, o 302
 * continua valendo pra quem abrir a URL da API direto.
 */
const reportPublicRouter = Router();

reportPublicRouter.get(
    "/:token",
    asyncHandler(async (req, res) => {
        const { downloadUrl } = await resolvePublicReportShareService(req.params.token);
        if (req.query.format === "json") {
            return handleSuccess({ res, data: { downloadUrl }, type: "report-share" });
        }
        res.redirect(302, downloadUrl);
    }),
);

export default reportPublicRouter;
