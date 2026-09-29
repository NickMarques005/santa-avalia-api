import { Router } from "express";
import { evaluationRoundsController } from "../controllers/evaluation.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventMember } from "@middlewares/requireEventMember.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";

/**
 * Mounted em
 * /events/:eventId/projects/:projectId/form-assignments/:formAssignmentId/rounds
 * (RDN Tarefa 4, 4.2).
 */
const evaluationRoundsRouter = Router({ mergeParams: true });

evaluationRoundsRouter.get("/", loadEvent, requireEventMember, evaluationRoundsController.listRounds);

evaluationRoundsRouter.post(
    "/",
    loadEvent,
    requireEventPermission("canManageEvaluations"),
    evaluationRoundsController.openRound,
);

export default evaluationRoundsRouter;
