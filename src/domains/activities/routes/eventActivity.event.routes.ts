import { Router } from "express";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventMember } from "@middlewares/requireEventMember.middleware";
import { eventActivityController } from "../controllers/eventActivity.controller";

// Montado em `/events/:eventId/activities` — leitura liberada a qualquer
// membro do evento (EventActivity é multi-leitor, RDN de Activity).
const eventActivityEventRouter = Router({ mergeParams: true });

eventActivityEventRouter.get("/", loadEvent, requireEventMember, eventActivityController.listFeed);
eventActivityEventRouter.get("/stats", loadEvent, requireEventMember, eventActivityController.getStats);

export default eventActivityEventRouter;
