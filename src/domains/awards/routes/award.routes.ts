import { Router } from "express";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventMember } from "@middlewares/requireEventMember.middleware";
import { requireEventNotArchived } from "@middlewares/requireEventNotArchived.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { eventAwardController, presentationAwardController } from "../controllers/award.controller";

/** Montado em /events/:eventId/awards. Leitura: membro (o serviço esconde até divulgar). Escrita: gestão de avaliações. */
export const eventAwardRouter = Router({ mergeParams: true });
const manage = [loadEvent, requireEventNotArchived, requireEventPermission("canManageEvaluations")];
eventAwardRouter.get("/", loadEvent, requireEventMember, eventAwardController.list);
eventAwardRouter.post("/", ...manage, eventAwardController.create);
eventAwardRouter.patch("/order", ...manage, eventAwardController.reorder);
eventAwardRouter.patch("/:awardId", ...manage, eventAwardController.update);
eventAwardRouter.delete("/:awardId", ...manage, eventAwardController.remove);

/** Montado em /presentations/:id/awards — acesso ("view"/"manage") checado no controller. */
export const presentationAwardRouter = Router({ mergeParams: true });
presentationAwardRouter.get("/", presentationAwardController.list);
presentationAwardRouter.post("/", presentationAwardController.create);
presentationAwardRouter.patch("/order", presentationAwardController.reorder);
presentationAwardRouter.post("/publish", presentationAwardController.publish);
presentationAwardRouter.post("/unpublish", presentationAwardController.unpublish);
presentationAwardRouter.patch("/:awardId", presentationAwardController.update);
presentationAwardRouter.delete("/:awardId", presentationAwardController.remove);
