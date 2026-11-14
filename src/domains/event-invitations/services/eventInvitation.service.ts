import { Types } from "mongoose";
import * as invitationRepo from "../repositories/eventInvitation.repository";
import * as eventCoreRepo from "@domains/events/repositories/eventCore.repository";
import * as eventMembersRepo from "@domains/events/repositories/eventMembers.repository";
import * as userRepo from "@domains/users/repositories/user.repository";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { resolveDeliveryChannels } from "@domains/notificationPreferences/services/notificationPreference.service";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { isRegistrationOpen } from "@domains/events/helpers/eventItemMapper.helper";
import { isDeadlinePassed } from "@domains/events/helpers/eventDeadline.helper";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { emitEventMemberSocket } from "@domains/events/helpers/emitEventMemberSocket.helper";
import { checkAndNotifyMainTaskProgress } from "@domains/events/services/eventMainTasks.service";
import { EventInvitationType } from "../types/eventInvitation.types";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

const INVITE_EXPIRY_DAYS = 7;
const FRONTEND_URL = process.env.FRONTEND_BASE_URL ?? "";

function inviteExpiresAt(): Date {
  const d = new Date();
  d.setDate(d.getDate() + INVITE_EXPIRY_DAYS);
  return d;
}

/**
 * Usuário solicita entrada no evento (entry_request).
 * Gates: não é membro, evento não é private, sem convite/solicitação
 * pendente, registration.enabled, !isPublished (regra nova — após publicado,
 * entrada só por convite). Sem aprovação manual (requireApproval=false),
 * entra direto sem criar registro.
 */
export const createEntryRequest = async (event: AcademicEvent, requesterUid: string) => {
  const requester = await userRepo.findUserByUid(requesterUid);
  if (!requester) throw new NotFoundError("Usuário não encontrado.");
  const requesterObjectId = requester._id as Types.ObjectId;

  const visibility = (event as any).settings?.visibility as string | undefined;
  if (visibility === "private") {
    throw new ForbiddenError("Este evento não aceita solicitações de entrada.");
  }

  const isMember = event.members?.some((m) => m.uid === requesterUid);
  if (isMember) throw new ConflictError("Você já é membro deste evento.");

  const registration = (event as any).settings?.registration;
  if (!isRegistrationOpen(registration, event.status)) {
    throw new ForbiddenError("Inscrições encerradas para este evento.");
  }
  if (event.isPublished) {
    throw new ForbiddenError(
      "Este evento já foi publicado — a entrada agora só acontece por convite.",
    );
  }
  // registrationDeadline/maxParticipants existem em EventRegistrationSettings
  // e são exibidos na UI de configurações, mas nunca eram checados aqui —
  // dava pra entrar/solicitar mesmo com prazo vencido ou evento lotado.
  // Prazo só com data vale até o FIM desse dia no fuso do evento (antes vencia à meia-noite UTC, 21h do dia anterior).
  if (isDeadlinePassed(registration.registrationDeadline)) {
    throw new ForbiddenError("O prazo de inscrição para este evento já encerrou.");
  }
  if (registration.maxParticipants != null) {
    const memberCount = event.members?.length ?? 0;
    if (memberCount >= registration.maxParticipants) {
      throw new ConflictError("Este evento atingiu o número máximo de participantes.");
    }
  }

  const eventObjectId = new Types.ObjectId(event.id);

  const existing = await invitationRepo.findPendingEntryRequestByRequester(
    eventObjectId,
    requesterObjectId,
  );
  if (existing) throw new ConflictError("Você já tem uma solicitação pendente para este evento.");

  // Edge case: já existe entry_invite pendente pra esse usuário — bloqueia em
  // vez de criar um registro duplicado/conflitante (RDN 1.4).
  const existingInvite = await invitationRepo.findPendingEntryInviteByTarget(
    eventObjectId,
    requesterObjectId,
  );
  if (existingInvite) {
    throw new ConflictError(
      "Você já tem um convite pendente para este evento — aceite-o para entrar.",
    );
  }

  // requireApproval=false: entra direto, sem criar convite (é pra isso que o campo existe).
  if (!registration.requireApproval) {
    await eventMembersRepo.addMembersToEvent(event.id, [requesterObjectId]);
    await eventMembersRepo.createEventMembership(event.id, requesterObjectId, "entry_request");

    const actor = buildActivityActor(requester);
    await recordEventActivity({
      eventId: event.id,
      kind: "manage-user-added",
      scope: "manage-user",
      message: `${bold(actor.name)} entrou no evento ${bold(event.name)}.`,
      entity: { type: "manage-user", label: event.name, avatarUrl: event.image?.url ?? null },
      actor,
    });
    emitEventMemberSocket(event.id, "entry_request_resolved", actor.id, {
      memberId: String(requesterObjectId),
    });
    // members (EventMainTask) pode ter virado true com essa entrada.
    checkAndNotifyMainTaskProgress(event.id, requesterUid);

    return { joined: true };
  }

  const invitation = await invitationRepo.createInvitation({
    eventId: eventObjectId,
    type: "entry_request",
    requesterId: requesterObjectId,
    expiresAt: inviteExpiresAt(),
  });

  const respondUrl = `${FRONTEND_URL}/events/${event.id}/members`;
  const organizers = event.organizers ?? [];

  for (const org of organizers) {
    await NotificationService.dispatchNotification({
      userId: org.id,
      title: "Nova solicitação de entrada",
      message: `${requester.name} quer participar de ${bold(event.name)}`,
      type: "event_entry_request",
      content: {
        invitationId: String(invitation._id),
        eventId: event.id,
        eventName: event.name,
        requestedBy: {
          id: String(requesterObjectId),
          name: requester.name,
          avatarUrl: (requester as any).avatar ?? undefined,
        },
        inviteStatus: "pending",
        redirectTo: respondUrl,
      },
    });

    // O canal e-mail respeita as preferências do organizador (matriz categoria × canal).
    const orgChannels = await resolveDeliveryChannels(org.id, "event_entry_request_received");
    const orgUser = orgChannels.email ? await userRepo.findUserById(org.id) : null;
    if (orgUser) {
      addTransactionalEmailJob({
        type: "event-join-request",
        payload: {
          organizerName: orgUser.name,
          organizerEmail: orgUser.email,
          requesterName: requester.name,
          eventName: event.name,
          respondUrl,
        },
      }).catch(() => {});
    }
  }

  emitEventMemberSocket(event.id, "entry_request_created", String(requesterObjectId), {
    invitationId: String(invitation._id),
  });

  return formatEntityId(invitation, { removeV: true, dateToIso: true, deep: true });
};

/**
 * Organizador (ou canInviteGuests) convida um usuário (entry_invite).
 */
export const createEntryInvite = async (
  event: AcademicEvent,
  actingUid: string,
  targetUserId: string,
) => {
  if (!Types.ObjectId.isValid(targetUserId))
    throw new BadRequestError("ID de usuário inválido.");
  const targetObjectId = new Types.ObjectId(targetUserId);

  const actingUser = await userRepo.findUserByUid(actingUid);
  if (!actingUser) throw new NotFoundError("Usuário não encontrado.");

  const target = await userRepo.findUserById(targetUserId);
  if (!target) throw new NotFoundError("Usuário alvo não encontrado.");
  if ((target as any).status !== "active") {
    throw new BadRequestError("Apenas usuários ativos podem ser convidados.");
  }

  const isMember = event.members?.some((m) => m.id === targetUserId);
  if (isMember) throw new ConflictError("Usuário já é membro do evento.");

  const eventObjectId = new Types.ObjectId(event.id);

  const existingInvite = await invitationRepo.findPendingEntryInviteByTarget(
    eventObjectId,
    targetObjectId,
  );
  if (existingInvite) throw new ConflictError("Já existe um convite pendente para este usuário.");

  // Edge case: já existe entry_request desse usuário — bloqueia em vez de
  // duplicar (o organizador só precisa ir aceitar a solicitação existente).
  const existingRequest = await invitationRepo.findPendingEntryRequestByRequester(
    eventObjectId,
    targetObjectId,
  );
  if (existingRequest) {
    throw new ConflictError(
      "Este usuário já solicitou entrada neste evento — aceite a solicitação existente em vez de convidá-lo.",
    );
  }

  const invitation = await invitationRepo.createInvitation({
    eventId: eventObjectId,
    type: "entry_invite",
    requesterId: actingUser._id as Types.ObjectId,
    targetId: targetObjectId,
    expiresAt: inviteExpiresAt(),
  });

  const respondUrl = `${FRONTEND_URL}/invitations/${String(invitation._id)}`;

  await NotificationService.dispatchNotification({
    userId: targetUserId,
    title: "Convite para evento",
    message: `${actingUser.name} convidou você para participar de ${bold(event.name)}`,
    type: "event_invitation",
    content: {
      invitationId: String(invitation._id),
      eventId: event.id,
      eventName: event.name,
      invitedBy: {
        id: String(actingUser._id),
        name: actingUser.name,
        avatarUrl: (actingUser as any).avatar ?? undefined,
      },
      inviteStatus: "pending",
      redirectTo: respondUrl,
    },
  });

  // O canal e-mail respeita as preferências do convidado (matriz categoria × canal).
  if ((await resolveDeliveryChannels(targetUserId, "event_invitation_received")).email) {
    addTransactionalEmailJob({
      type: "event-invite",
      payload: {
        name: target.name,
        email: target.email,
        eventName: event.name,
        invitedByName: actingUser.name,
        respondUrl,
      },
    }).catch(() => {});
  }

  emitEventMemberSocket(event.id, "entry_invite_sent", String(actingUser._id), {
    invitationId: String(invitation._id),
    memberId: targetUserId,
  });

  return formatEntityId(invitation, { removeV: true, dateToIso: true, deep: true });
};

export const acceptInvitation = async (invitationId: string, actingUid: string) =>
  respondToInvitation(invitationId, actingUid, "accepted");

export const rejectInvitation = async (invitationId: string, actingUid: string) =>
  respondToInvitation(invitationId, actingUid, "rejected");

/**
 * Autorização: entry_invite → só targetId. entry_request → qualquer
 * organizador atual do evento (resolvido em organizerIds, nunca gravado).
 */
const respondToInvitation = async (
  invitationId: string,
  actingUid: string,
  response: "accepted" | "rejected",
) => {
  if (!Types.ObjectId.isValid(invitationId))
    throw new BadRequestError("ID de convite inválido.");

  const invitation = await invitationRepo.findInvitationById(invitationId);
  if (!invitation) {
    throw new NotFoundError(
      "Convite ou solicitação não encontrado(a) — pode já ter sido respondido(a) ou expirado.",
    );
  }

  if (new Date() > invitation.expiresAt) {
    await invitationRepo.deleteInvitationById(invitationId);
    throw new BadRequestError("Este convite expirou.");
  }

  const actingUser = await userRepo.findUserByUid(actingUid);
  if (!actingUser) throw new NotFoundError("Usuário não encontrado.");
  const actingObjectId = actingUser._id as Types.ObjectId;

  const eventDoc = await eventCoreRepo.findEventById(String(invitation.eventId));
  if (!eventDoc) throw new NotFoundError("Evento não encontrado.");
  const eventAny = eventDoc as any;

  if (invitation.type === "entry_invite") {
    if (String(invitation.targetId) !== String(actingObjectId)) {
      throw new ForbiddenError("Você não tem permissão para responder a este convite.");
    }
  } else {
    const isOrganizer = (eventAny.organizerIds ?? []).some(
      (id: any) => String(id) === String(actingObjectId),
    );
    if (!isOrganizer) {
      throw new ForbiddenError(
        "Apenas organizadores do evento podem responder a esta solicitação.",
      );
    }
  }

  // Vagas: aprovar uma solicitação também respeita o limite (outras pessoas podem ter entrado desde que ela foi
  // feita) — a solicitação continua pendente. Convite enviado pela organização não passa pelo limite: é decisão dela.
  if (response === "accepted" && invitation.type === "entry_request") {
    const maxParticipants = eventAny.settings?.registration?.maxParticipants;
    if (maxParticipants != null && (eventAny.memberIds?.length ?? 0) >= maxParticipants) {
      throw new ConflictError("Este evento atingiu o número máximo de participantes.");
    }
  }

  await invitationRepo.deleteInvitationById(invitationId);
  // Resolve todas as notificações desse convite (alvo + demais organizadores,
  // no caso de entry_request) — pra parem de exibir ações que não existem mais.
  await NotificationService.resolveInvitationNotifications(invitationId, response);

  const eventId = String(invitation.eventId);
  const eventName = eventAny.name as string;
  const eventImageUrl = eventAny.image?.url ?? null;
  const socketSubType =
    invitation.type === "entry_invite" ? "entry_invite_resolved" : "entry_request_resolved";

  if (response === "accepted") {
    const newMemberObjectId =
      invitation.type === "entry_invite" ? invitation.targetId! : invitation.requesterId;

    await eventMembersRepo.addMembersToEvent(eventId, [newMemberObjectId]);
    await eventMembersRepo.createEventMembership(eventId, newMemberObjectId, invitation.type);

    const newMemberUser = await userRepo.findUserById(String(newMemberObjectId));
    const actor = buildActivityActor(actingUser);

    await recordEventActivity({
      eventId,
      kind: "manage-user-added",
      scope: "manage-user",
      message: `${newMemberUser?.name ? bold(newMemberUser.name) : "Um usuário"} entrou no evento ${bold(eventName)}.`,
      entity: { type: "manage-user", label: eventName, avatarUrl: eventImageUrl },
      actor,
    });

    emitEventMemberSocket(eventId, socketSubType, actor.id, {
      memberId: String(newMemberObjectId),
      invitationId,
    });
    // members (EventMainTask) pode ter virado true com essa entrada.
    checkAndNotifyMainTaskProgress(eventId, actingUid);
  } else {
    emitEventMemberSocket(eventId, socketSubType, String(actingObjectId), { invitationId });
  }

  // Notifica a outra parte — requesterId é sempre "quem precisa saber o
  // resultado": o organizador que convidou (entry_invite) ou quem solicitou
  // entrada (entry_request). Simétrico nos dois sentidos agora.
  const otherPartyId = String(invitation.requesterId);
  if (otherPartyId !== String(actingObjectId)) {
    const verb =
      response === "accepted"
        ? invitation.type === "entry_invite"
          ? "aceitou seu convite para"
          : "aceitou a solicitação de entrada em"
        : invitation.type === "entry_invite"
          ? "recusou seu convite para"
          : "recusou a solicitação de entrada em";

    await NotificationService.dispatchNotification({
      userId: otherPartyId,
      title: response === "accepted" ? "Convite/solicitação aceito(a)" : "Convite/solicitação recusado(a)",
      message: `${actingUser.name} ${verb} ${bold(eventName)}.`,
      type: "event",
      trigger: "event_invitation_resolved",
      content: {
        eventId,
        eventName,
        actor: {
          id: String(actingObjectId),
          name: actingUser.name,
          avatarUrl: (actingUser as any).avatar ?? undefined,
        },
      },
    });
  }

  return { eventId, invitationId, type: invitation.type as EventInvitationType, response };
};

/** Cancela um entry_invite ainda pendente — quem convidou ou qualquer organizador. */
export const cancelInvitation = async (invitationId: string, actingUid: string) => {
  if (!Types.ObjectId.isValid(invitationId))
    throw new BadRequestError("ID de convite inválido.");

  const invitation = await invitationRepo.findInvitationById(invitationId);
  if (!invitation) throw new NotFoundError("Convite não encontrado.");
  if (invitation.type !== "entry_invite") {
    throw new BadRequestError("Apenas convites (entry_invite) podem ser cancelados.");
  }

  const actingUser = await userRepo.findUserByUid(actingUid);
  if (!actingUser) throw new NotFoundError("Usuário não encontrado.");

  const eventDoc = await eventCoreRepo.findEventById(String(invitation.eventId));
  if (!eventDoc) throw new NotFoundError("Evento não encontrado.");
  const isOrganizer = ((eventDoc as any).organizerIds ?? []).some(
    (id: any) => String(id) === String(actingUser._id),
  );
  const isInviter = String(invitation.requesterId) === String(actingUser._id);
  if (!isOrganizer && !isInviter) {
    throw new ForbiddenError("Você não tem permissão para cancelar este convite.");
  }

  await invitationRepo.deleteInvitationById(invitationId);
  await NotificationService.resolveInvitationNotifications(invitationId, "cancelled");

  emitEventMemberSocket(
    String(invitation.eventId),
    "entry_invite_resolved",
    String(actingUser._id),
    { invitationId },
  );
};

/** Reenvia a notificação/email de um entry_invite pendente, resetando expiresAt pra +7 dias. */
export const resendInvitation = async (invitationId: string, actingUid: string) => {
  if (!Types.ObjectId.isValid(invitationId))
    throw new BadRequestError("ID de convite inválido.");

  const invitation = await invitationRepo.findInvitationById(invitationId);
  if (!invitation) throw new NotFoundError("Convite não encontrado.");
  if (invitation.type !== "entry_invite") {
    throw new BadRequestError("Apenas convites (entry_invite) podem ser reenviados.");
  }

  const actingUser = await userRepo.findUserByUid(actingUid);
  if (!actingUser) throw new NotFoundError("Usuário não encontrado.");

  const eventDoc = await eventCoreRepo.findEventById(String(invitation.eventId));
  if (!eventDoc) throw new NotFoundError("Evento não encontrado.");
  const isOrganizer = ((eventDoc as any).organizerIds ?? []).some(
    (id: any) => String(id) === String(actingUser._id),
  );
  const isInviter = String(invitation.requesterId) === String(actingUser._id);
  if (!isOrganizer && !isInviter) {
    throw new ForbiddenError("Você não tem permissão para reenviar este convite.");
  }

  const target = await userRepo.findUserById(String(invitation.targetId));
  if (!target) throw new NotFoundError("Usuário convidado não encontrado.");

  const updated = await invitationRepo.updateInvitationExpiry(invitationId, inviteExpiresAt());

  const eventName = (eventDoc as any).name as string;
  const respondUrl = `${FRONTEND_URL}/invitations/${invitationId}`;

  await NotificationService.dispatchNotification({
    userId: String(invitation.targetId),
    title: "Convite para evento",
    message: `${actingUser.name} reenviou o convite para participar de ${bold(eventName)}`,
    type: "event_invitation",
    content: {
      invitationId,
      eventId: String(invitation.eventId),
      eventName,
      invitedBy: {
        id: String(actingUser._id),
        name: actingUser.name,
        avatarUrl: (actingUser as any).avatar ?? undefined,
      },
      inviteStatus: "pending",
      redirectTo: respondUrl,
    },
  });

  if ((await resolveDeliveryChannels(String(invitation.targetId), "event_invitation_received")).email) {
    addTransactionalEmailJob({
      type: "event-invite",
      payload: {
        name: target.name,
        email: target.email,
        eventName,
        invitedByName: actingUser.name,
        respondUrl,
      },
    }).catch(() => {});
  }

  return formatEntityId(updated, { removeV: true, dateToIso: true, deep: true });
};

export const listInvitations = async (
  eventId: string,
  opts: { type?: EventInvitationType; page?: number; limit?: number; search?: string },
) => {
  // findPaginatedByEvent já devolve o shape final (requester/target
  // denormalizados, ids como string) — sem formatEntityId aqui, os itens já
  // não têm mais _id/ObjectId pra formatar.
  return invitationRepo.findPaginatedByEvent(eventId, opts);
};
