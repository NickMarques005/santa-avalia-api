import { Router } from "express";
import { isAuthenticatedMiddleware } from "@middlewares/authenticateUser.middleware";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { eventInvitationController } from "../controllers/eventInvitation.controller";

// Rotas montadas em /invitations
const invitationRouter = Router();

invitationRouter.use(isAuthenticatedMiddleware);

// Responder a um convite ou solicitação (o targetId responde)
invitationRouter.patch("/:invitationId", eventInvitationController.respondToInvitation);

export default invitationRouter;

// Rotas montadas em /events/:id/members pelo eventRouter
export const eventInvitationSubRouter = Router({ mergeParams: true });

// POST /events/:id/members/invite — convidar usuário (requer canManageMembers)
eventInvitationSubRouter.post(
  "/invite",
  loadEvent,
  requireEventPermission("canManageMembers"),
  eventInvitationController.inviteMember
);
