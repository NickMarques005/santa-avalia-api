import { Job } from "bullmq";
import { deleteExpiredInvitations } from "@domains/event-invitations/repositories/eventInvitation.repository";

export const cleanupExpiredEventInvitationsProcessor = async (_job: Job) => {
  const result = await deleteExpiredInvitations();

  if (result.deletedCount > 0) {
    console.log(
      `🧹 (cleanup-event-invitations) ${result.deletedCount} convite(s)/solicitação(ões) expirado(s) removido(s).`,
    );
  }
};
