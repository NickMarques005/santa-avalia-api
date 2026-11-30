import { Router } from "express";
import { openAssignmentController } from "../controllers/evaluation.controller";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventMember } from "@middlewares/requireEventMember.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";

/**
 * Mounted em /events/:eventId/open-assignments — vínculos "abertos" que o próprio avaliador pode começar a avaliar.
 * A permissão `canGrade` é checada no serviço (precisa devolver lista vazia, não 403, para quem não avalia).
 */
const openAssignmentRouter = Router({ mergeParams: true });

openAssignmentRouter.get("/", loadEvent, requireEventMember, openAssignmentController.list);
// Encerrar/reabrir vagas: { closed, formAssignmentIds? } — sem ids age em todos os elegíveis do evento.
openAssignmentRouter.patch("/closure", loadEvent, requireEventPermission("canManageEvaluations"), openAssignmentController.setClosed);
openAssignmentRouter.post("/:formAssignmentId/claim", loadEvent, requireEventMember, openAssignmentController.claim);
openAssignmentRouter.delete("/:formAssignmentId/claim", loadEvent, requireEventMember, openAssignmentController.release);

export default openAssignmentRouter;
