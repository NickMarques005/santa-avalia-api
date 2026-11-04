import { Router } from "express";
import { loadEvent } from "@middlewares/loadEvent.middleware";
import { requireEventPermission } from "@middlewares/requireEventPermission.middleware";
import { requireEventMember } from "@middlewares/requireEventMember.middleware";
import { requireEventNotArchived } from "@middlewares/requireEventNotArchived.middleware";
import { requireEventNotFinished } from "@middlewares/requireEventPhase.middleware";
import { eventInvitationController } from "../controllers/eventInvitation.controller";

/**
 * Montado em /events/:id/invitations pelo eventRouter (mergeParams). Nesting
 * sob /events/:id/... — não /events/:invitationId/... como o rascunho do RDN
 * sugeriu — consistente com o resto do router de eventos, e o próprio
 * service confere invitation.eventId contra req.params.id de graça.
 */
export const eventInvitationSubRouter = Router({ mergeParams: true });

// Qualquer autenticado — checagens (membro já, registration.enabled,
// !isPublished, etc.) são internas ao service.
eventInvitationSubRouter.post(
  "/entry-request",
  loadEvent,
  requireEventNotArchived,
  requireEventNotFinished("solicitar entrada"),
  eventInvitationController.createEntryRequest,
);

// Organizador, canManageMembers ou canInviteGuests.
eventInvitationSubRouter.post(
  "/entry-invite",
  loadEvent,
  requireEventPermission("canManageMembers", "canInviteGuests"),
  requireEventNotArchived,
  requireEventNotFinished("convidar pessoas"),
  eventInvitationController.createEntryInvite,
);

// Qualquer membro do evento (leitura).
eventInvitationSubRouter.get(
  "/",
  loadEvent,
  requireEventMember,
  eventInvitationController.listInvitations,
);

eventInvitationSubRouter.post(
  "/:invitationId/accept",
  loadEvent,
  requireEventNotArchived,
  requireEventNotFinished("aceitar convites"),
  eventInvitationController.acceptInvitation,
);

eventInvitationSubRouter.post(
  "/:invitationId/reject",
  loadEvent,
  requireEventNotArchived,
  eventInvitationController.rejectInvitation,
);

eventInvitationSubRouter.delete(
  "/:invitationId",
  loadEvent,
  requireEventNotArchived,
  eventInvitationController.cancelInvitation,
);

eventInvitationSubRouter.post(
  "/:invitationId/resend",
  loadEvent,
  requireEventNotArchived,
  requireEventNotFinished("reenviar convites"),
  eventInvitationController.resendInvitation,
);

export default eventInvitationSubRouter;
