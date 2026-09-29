import { Router } from "express";
import { eventSessionController } from "../controllers/eventSession.controller";

/** Mounted em /events/:eventId/projects/:projectId/sessions. */
const eventSessionProjectRouter = Router({ mergeParams: true });

eventSessionProjectRouter.get("/", eventSessionController.getSessionsForProject);

export default eventSessionProjectRouter;
