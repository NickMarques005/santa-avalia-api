import { Types } from "mongoose";
import * as invitationRepo from "../repositories/eventInvitation.repository";
import * as eventRepo from "@domains/events/repositories/event.repository";
import * as userRepo from "@domains/users/repositories/user.repository";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { addEventInviteEmailJob } from "@resources/queues/workers/mail/eventInvite/eventInvite.mail.job";
import { addEventJoinRequestEmailJob } from "@resources/queues/workers/mail/eventJoinRequest/eventJoinRequest.mail.job";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";

const INVITE_EXPIRY_DAYS = 7;
const FRONTEND_URL = process.env.FRONTEND_BASE_URL ?? "";

function inviteExpiresAt(): Date {
  const d = new Date();
  d.setDate(d.getDate() + INVITE_EXPIRY_DAYS);
  return d;
}

/**
 * Cria entry_invite: organizer convida usuario para o evento.
 * Dispara notificacao in-app e job de email para o targetId.
 */
export const createInvite = async (
  event: AcademicEvent,
  requesterId: string, // Firebase UID do organizer/canManageMembers
  targetMongoId: Types.ObjectId // MongoDB _id do usuario convidado
) => {
  const requester = await userRepo.findUserByUid(requesterId);
  if (!requester) throw new NotFoundError("Solicitante não encontrado.");

  const target = await userRepo.findUserById(String(targetMongoId));
  if (!target) throw new NotFoundError("Usuário alvo não encontrado.");
  if ((target as any).status !== "active") {
    throw new BadRequestError("Apenas usuários ativos podem ser convidados.");
  }

  // Evita convites duplicados pendentes
  const existing = await invitationRepo.findPendingInvitationByTarget(
    new Types.ObjectId(event.id),
    targetMongoId,
    "entry_invite"
  );
  if (existing) throw new ConflictError("Já existe um convite pendente para este usuário.");

  // Verifica se ja e membro
  const isMember = event.members?.some((m) => m.id === String(targetMongoId));
  if (isMember) throw new ConflictError("Usuário já é membro do evento.");

  const invitation = await invitationRepo.createInvitation({
    eventId: new Types.ObjectId(event.id),
    type: "entry_invite",
    status: "pending",
    requesterId: requester._id as Types.ObjectId,
    targetId: targetMongoId,
    expiresAt: inviteExpiresAt(),
  });

  const respondUrl = `${FRONTEND_URL}/invitations/${String(invitation._id)}`;

  // Notificacao in-app para o usuario convidado
  await NotificationService.dispatchNotification({
    userId: String(targetMongoId),
    title: "Convite para evento",
    message: `${requester.name} convidou você para participar de "${event.name}"`,
    type: "event_invitation",
    content: {
      invitationId: String(invitation._id),
      eventId: event.id,
      eventName: event.name,
      invitedBy: {
        id: String(requester._id),
        name: requester.name,
        avatarUrl: (requester as any).avatar ?? undefined,
      },
      redirectTo: respondUrl,
    },
  });

  // Email para o usuario convidado
  await addEventInviteEmailJob({
    name: target.name,
    email: target.email,
    eventName: event.name,
    invitedByName: requester.name,
    respondUrl,
  });

  return formatEntityId(invitation, { removeV: true, dateToIso: true, deep: true });
};

/**
 * Cria entry_request: usuario solicita entrada no evento.
 * Dispara notificacao in-app e job de email para o organizer (targetId).
 */
export const createJoinRequest = async (
  event: AcademicEvent,
  requesterId: string // Firebase UID do usuario que quer entrar
) => {
  const requester = await userRepo.findUserByUid(requesterId);
  if (!requester) throw new NotFoundError("Usuário não encontrado.");

  if (!(event as any).settings?.registration?.enabled) {
    throw new ForbiddenError("Inscrições encerradas para este evento.");
  }

  const isMember = event.members?.some((m) => m.uid === requesterId);
  if (isMember) throw new ConflictError("Você já é membro deste evento.");

  // Evita solicitacoes duplicadas pendentes
  const existing = await invitationRepo.findPendingRequestByRequester(
    new Types.ObjectId(event.id),
    requester._id as Types.ObjectId
  );
  if (existing) throw new ConflictError("Você já tem uma solicitação pendente para este evento.");

  // Se nao requer aprovacao, adiciona direto (auto-join)
  if (!(event as any).settings?.registration?.requireApproval) {
    await eventRepo.addMembersToEvent(event.id, [requester._id as Types.ObjectId]);
    return { joined: true };
  }

  // Pega o primeiro organizer para notificar
  const organizerMember = event.organizers?.[0];
  const targetOrganizer = organizerMember
    ? await userRepo.findUserByUid(organizerMember.uid)
    : null;

  const invitation = await invitationRepo.createInvitation({
    eventId: new Types.ObjectId(event.id),
    type: "entry_request",
    status: "pending",
    requesterId: requester._id as Types.ObjectId,
    targetId: (targetOrganizer?._id as Types.ObjectId) ?? (requester._id as Types.ObjectId),
    expiresAt: inviteExpiresAt(),
  });

  const respondUrl = `${FRONTEND_URL}/events/${event.id}/members`;

  // Notificacao in-app para o organizer
  if (targetOrganizer) {
    await NotificationService.dispatchNotification({
      userId: String(targetOrganizer._id),
      title: "Nova solicitação de entrada",
      message: `${requester.name} quer participar de "${event.name}"`,
      type: "event_invitation",
      content: {
        invitationId: String(invitation._id),
        eventId: event.id,
        eventName: event.name,
        invitedBy: {
          id: String(requester._id),
          name: requester.name,
          avatarUrl: (requester as any).avatar ?? undefined,
        },
        redirectTo: respondUrl,
      },
    });

    // Email para o organizer
    await addEventJoinRequestEmailJob({
      organizerName: targetOrganizer.name,
      organizerEmail: targetOrganizer.email,
      requesterName: requester.name,
      eventName: event.name,
      respondUrl,
    });
  }

  return formatEntityId(invitation, { removeV: true, dateToIso: true, deep: true });
};

/**
 * Responde a um convite ou solicitacao.
 * Valida que userId (Firebase UID) e o targetId do convite.
 */
export const respondToInvitation = async (
  invitationId: string,
  userId: string, // Firebase UID
  response: "accepted" | "rejected"
) => {
  if (!Types.ObjectId.isValid(invitationId)) throw new BadRequestError("ID de convite inválido.");

  const invitation = await invitationRepo.findInvitationById(invitationId);
  if (!invitation) throw new NotFoundError("Convite não encontrado.");
  if (invitation.status !== "pending") throw new BadRequestError("Este convite já foi respondido.");
  if (new Date() > invitation.expiresAt) {
    await invitationRepo.updateInvitationStatus(invitationId, "expired");
    throw new BadRequestError("Este convite expirou.");
  }

  const user = await userRepo.findUserByUid(userId);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  // Valida que o usuario respondendo e o targetId
  if (String(user._id) !== String(invitation.targetId)) {
    throw new ForbiddenError("Você não tem permissão para responder a este convite.");
  }

  const updated = await invitationRepo.updateInvitationStatus(
    invitationId,
    response,
    new Date()
  );

  if (response === "accepted") {
    // entry_invite: adiciona o targetId (usuario convidado) ao evento
    // entry_request: adiciona o requesterId (usuario que solicitou) ao evento
    const userToAdd =
      invitation.type === "entry_invite" ? invitation.targetId : invitation.requesterId;
    await eventRepo.addMembersToEvent(invitation.eventId, [userToAdd]);
  }

  // Notifica o requesterId quando entry_invite e rejeitado
  if (invitation.type === "entry_invite" && response === "rejected") {
    const event = await eventRepo.findEventById(String(invitation.eventId));
    await NotificationService.dispatchNotification({
      userId: String(invitation.requesterId),
      title: "Convite recusado",
      message: `Seu convite para "${(event as any)?.name ?? "o evento"}" foi recusado.`,
      type: "event_invitation",
      content: {
        invitationId: String(invitation._id),
        eventId: String(invitation.eventId),
        eventName: (event as any)?.name ?? "",
        // quem rejeitou o convite (o usuário que recebeu o invite)
        invitedBy: {
          id: String(user._id),
          name: user.name,
          avatarUrl: (user as any).avatar ?? undefined,
        },
      },
    });
  }

  return formatEntityId(updated, { removeV: true, dateToIso: true, deep: true });
};

/** Marca como expired convites passados do expiresAt. Chamado por job periodico. */
export const expireInvitations = async () => {
  return invitationRepo.expirePendingInvitations();
};
