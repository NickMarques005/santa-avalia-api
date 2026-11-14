import { Router } from "express";
import { openAssignmentController } from "../controllers/evaluation.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventMember } from "@middlewares/requireEventMember.middleware";

/**
 * Mounted em /events/:eventId/open-assignments — vínculos "abertos" que o próprio avaliador pode começar a avaliar.
 * A permissão `canGrade` é checada no serviço (precisa devolver lista vazia, não 403, para quem não avalia).
 */
const openAssignmentRouter = Router({ mergeParams: true });

openAssignmentRouter.get("/", loadEvent, requireEventMember, openAssignmentController.list);
openAssignmentRouter.post("/:formAssignmentId/claim", loadEvent, requireEventMember, openAssignmentController.claim);
openAssignmentRouter.delete("/:formAssignmentId/claim", loadEvent, requireEventMember, openAssignmentController.release);

export default openAssignmentRouter;
