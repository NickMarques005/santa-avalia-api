import { Router } from "express";
import { consolidationController } from "../controllers/consolidation.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";

/**
 * Consolidação das avaliações (Fase 4b) — leitura, só para quem gerencia avaliações (ou organiza o evento). O avaliador
 * NÃO vê a nota dos outros; a publicação de resultados é a Fase 6.
 *
 *  - `eventResultsRouter`   mounted em /events/:eventId/results
 *  - `projectResultRouter`  mounted em /events/:eventId/projects/:projectId/result
 *  - `consolidatedRouter`   mounted em /events/:eventId/projects/:projectId/form-assignments/:formAssignmentId/consolidated
 */
export const eventResultsRouter = Router({ mergeParams: true });
eventResultsRouter.get("/", loadEvent, requireEventPermission("canManageEvaluations"), consolidationController.getEventResults);

export const projectResultRouter = Router({ mergeParams: true });
// Sem requireEventPermission: o controller decide (gestão vê tudo; o avaliador só o resumo do que avaliou, se o evento liberar).
projectResultRouter.get("/", loadEvent, consolidationController.getProjectResult);

export const consolidatedRouter = Router({ mergeParams: true });
consolidatedRouter.get("/", loadEvent, requireEventPermission("canManageEvaluations"), consolidationController.getConsolidated);
