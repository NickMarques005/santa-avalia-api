import * as eventMembersRepo from "../repositories/eventMembers.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { NotificationService } from "@domains/notifications/services/notification.service";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { countDistinctActiveActors } from "@domains/activities/repositories/eventActivity.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { emitEventMemberSocket } from "../helpers/emitEventMemberSocket.helper";
import { userCanBeEventOrganizer } from "../helpers/userCanBeEventOrganizer.helper";
import { FindEventMembersOpts } from "../repositories/eventMembers.repository";
import { checkAndNotifyMainTaskProgress } from "./eventMainTasks.service";
import { releaseEvaluationsOfRemovedEvaluator } from "@domains/evaluations/services/evaluatorRemoval.service";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

/**
 * Lista paginada de membros — diferente do array eager populado pelo
 * loadEvent (usado pra checagem de permissão, não pra UI de listagem).
 */
export const listMembersPaginated = async (
  event: AcademicEvent,
  opts: FindEventMembersOpts,
) => {
  const memberIds = (event.memberIds ?? []).map((id) => new Types.ObjectId(id));
  const organizerIdSet = new Set(event.organizerIds ?? []);
  return eventMembersRepo.findEventMembersPaginated(
    event.id,
    memberIds,
    organizerIdSet,
    opts,
  );
};

export interface MemberEngagementSummary {
  totalMembers: number;
  activeMembers: number;
  activePercentage: number;
  periodDays: number;
}

const ENGAGEMENT_PERIOD_DAYS = 7;

/**
 * Métricas de engajamento da semana (CollaboratorsSection) — `activeMembers`
 * conta atores distintos, dentre os membros ATUAIS do evento, com ao menos
 * uma EventActivity nos últimos `periodDays` dias. A interpretação em
 * tier/mensagem (ex.: "Ótimo engajamento!") fica no frontend, que também
 * decide como tratar times muito pequenos (% pouco significativo).
 */
export const getMemberEngagement = async (
  event: AcademicEvent,
): Promise<MemberEngagementSummary> => {
  const memberIds = event.memberIds ?? [];
  const totalMembers = memberIds.length;
  const since = new Date(Date.now() - ENGAGEMENT_PERIOD_DAYS * 24 * 60 * 60 * 1000);

  const activeMembers =
    totalMembers > 0
      ? await countDistinctActiveActors(event.id, memberIds, since)
      : 0;

  return {
    totalMembers,
    activeMembers,
    activePercentage: totalMembers > 0 ? Math.round((activeMembers / totalMembers) * 100) : 0,
    periodDays: ENGAGEMENT_PERIOD_DAYS,
  };
};

/**
 * Remove membro do evento. Não pode remover o único organizer.
 * Requer canManageMembers ou organizador (verificado no middleware).
 */
export const removeMember = async (
  event: AcademicEvent,
  actingUserId: string,
  targetMemberId: string,
) => {
  if (!Types.ObjectId.isValid(targetMemberId))
    throw new BadRequestError("ID de membro inválido.");

  const isMember = event.memberIds?.includes(targetMemberId);
  if (!isMember) throw new NotFoundError("Usuário não é membro deste evento.");

  const isOrganizer = event.organizers?.some((o) => o.id === targetMemberId);
  if (isOrganizer) {
    const remainingOrganizers = event.organizers?.length ?? 0;
    if (remainingOrganizers <= 1) {
      throw new BadRequestError(
        "Não é possível remover o único organizador do evento.",
      );
    }
  }

  const targetObjectId = new Types.ObjectId(targetMemberId);
  const updated = await eventMembersRepo.removeMemberFromEvent(
    event.id,
    targetObjectId,
  );
  if (!updated) throw new NotFoundError("Evento não encontrado.");
  await eventMembersRepo.deleteEventMembership(event.id, targetObjectId);
  await releaseEvaluationsOfRemovedEvaluator(event.id, targetMemberId);

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyMemberRemoved(mapped, actingUserId, targetMemberId).catch((err) => {
    console.error(
      "(removeMember) Falha ao registrar activity/emitir socket:",
      err,
    );
  });

  return mapped;
};

const notifyMemberRemoved = async (
  event: AcademicEvent,
  actingUserId: string,
  targetMemberId: string,
) => {
  const actingUser = await userRepo.findUserByUid(actingUserId);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;

  await recordEventActivity({
    eventId: event.id,
    kind: "manage-user-removed",
    scope: "manage-user",
    message: actor
      ? `${bold(actor.name)} removeu um membro do evento ${bold(event.name)}.`
      : `Um membro foi removido do evento ${bold(event.name)}.`,
    entity: { type: "manage-user", label: event.name, avatarUrl: event.image?.url ?? null },
    actor,
  });

  emitEventMemberSocket(event.id, "member_removed", actor?.id ?? actingUserId, {
    memberId: targetMemberId,
  });
};

/**
 * Promove membro existente a organizer. Requer organizador (verificado no
 * middleware). Alvo precisa ter role global administrador/gerente.
 */
export const setOrganizer = async (
  event: AcademicEvent,
  actingUserId: string,
  targetMemberId: string,
) => {
  if (!Types.ObjectId.isValid(targetMemberId))
    throw new BadRequestError("ID de membro inválido.");

  const isMember = event.memberIds?.includes(targetMemberId);
  if (!isMember)
    throw new BadRequestError(
      "O usuário precisa ser membro do evento antes de ser promovido a organizador.",
    );

  const alreadyOrganizer = event.organizers?.some((o) => o.id === targetMemberId);
  if (alreadyOrganizer)
    throw new ConflictError("O usuário já é organizador do evento.");

  const target = await userRepo.findUserById(targetMemberId);
  if (!target) throw new NotFoundError("Usuário não encontrado.");
  if (!userCanBeEventOrganizer(target.role as any)) {
    throw new BadRequestError(
      "Apenas usuários com cargo gerente ou administrador podem ser organizadores.",
    );
  }

  const targetObjectId = new Types.ObjectId(targetMemberId);
  const updated = await eventMembersRepo.addOrganizerToEvent(event.id, targetObjectId);
  if (!updated) throw new NotFoundError("Evento não encontrado.");

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyOrganizerChange(mapped, actingUserId, targetMemberId, "organizer_assigned").catch(
    (err) => {
      console.error(
        "(setOrganizer) Falha ao registrar activity/emitir socket:",
        err,
      );
    },
  );

  return mapped;
};

/**
 * Remove role de organizer sem remover do evento. Requer organizador.
 * Não pode remover o único organizer.
 */
export const removeOrganizer = async (
  event: AcademicEvent,
  actingUserId: string,
  targetMemberId: string,
) => {
  if (!Types.ObjectId.isValid(targetMemberId))
    throw new BadRequestError("ID de membro inválido.");

  const isOrganizer = event.organizers?.some((o) => o.id === targetMemberId);
  if (!isOrganizer)
    throw new BadRequestError("O usuário não é organizador deste evento.");

  const remainingOrganizers = event.organizers?.length ?? 0;
  if (remainingOrganizers <= 1) {
    throw new BadRequestError(
      "Não é possível remover o único organizador do evento.",
    );
  }

  const targetObjectId = new Types.ObjectId(targetMemberId);
  const updated = await eventMembersRepo.removeOrganizerFromEvent(
    event.id,
    targetObjectId,
  );
  if (!updated) throw new NotFoundError("Evento não encontrado.");

  const mapped = formatEntityId(updated, {
    removeV: true,
    dateToIso: true,
    deep: true,
  }) as AcademicEvent;

  notifyOrganizerChange(mapped, actingUserId, targetMemberId, "organizer_unassigned").catch(
    (err) => {
      console.error(
        "(removeOrganizer) Falha ao registrar activity/emitir socket:",
        err,
      );
    },
  );

  return mapped;
};

const ORGANIZER_CHANGE_META = {
  organizer_assigned: {
    kind: "organizer-assigned" as const,
    message: (actorName: string | undefined, eventName: string) =>
      actorName
        ? `${bold(actorName)} promoveu um membro a organizador do evento ${bold(eventName)}.`
        : `Um membro foi promovido a organizador do evento ${bold(eventName)}.`,
  },
  organizer_unassigned: {
    kind: "organizer-unassigned" as const,
    message: (actorName: string | undefined, eventName: string) =>
      actorName
        ? `${bold(actorName)} removeu um organizador do evento ${bold(eventName)}.`
        : `Um organizador foi removido do evento ${bold(eventName)}.`,
  },
};

const notifyOrganizerChange = async (
  event: AcademicEvent,
  actingUserId: string,
  targetMemberId: string,
  subType: "organizer_assigned" | "organizer_unassigned",
) => {
  const actingUser = await userRepo.findUserByUid(actingUserId);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;
  const meta = ORGANIZER_CHANGE_META[subType];

  await recordEventActivity({
    eventId: event.id,
    kind: meta.kind,
    scope: "manage-user",
    message: meta.message(actor?.name, event.name),
    entity: { type: "manage-user", label: event.name, avatarUrl: event.image?.url ?? null },
    actor,
  });

  emitEventMemberSocket(event.id, subType, actor?.id ?? actingUserId, {
    memberId: targetMemberId,
  });
};

/**
 * O próprio usuário sai do evento.
 * Organizador não pode sair se for o único organizer.
 */
export const leaveEvent = async (event: AcademicEvent, userId: string) => {
  const user = await userRepo.findUserByUid(userId);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const userObjectId = user._id as Types.ObjectId;

  const isOrganizer = event.organizers?.some((o) => o.uid === userId);
  if (isOrganizer) {
    const remainingOrganizers = event.organizers?.length ?? 0;
    if (remainingOrganizers <= 1) {
      throw new BadRequestError(
        "Você é o único organizador. Transfira a organização antes de sair.",
      );
    }
  }

  const updated = await eventMembersRepo.removeMemberFromEvent(event.id, userObjectId);
  if (!updated) throw new NotFoundError("Evento não encontrado.");
  await eventMembersRepo.deleteEventMembership(event.id, userObjectId);
  // Depois do fim as avaliações são histórico: sair do evento não pode apagá-las nem tirar o avaliador do vínculo.
  if (!isEventClosedStatus(event.status)) await releaseEvaluationsOfRemovedEvaluator(event.id, String(userObjectId));

  // Notifica os organizers que um membro saiu
  const organizers = event.organizers ?? [];
  for (const org of organizers) {
    if (org.uid === userId) continue;
    await NotificationService.dispatchNotification({
      userId: org.id,
      title: "Membro saiu do evento",
      message: `${user.name} saiu de ${bold(event.name)}.`,
      type: "event",
      trigger: "event_member_left",
      content: {
        eventId: event.id,
        eventName: event.name,
        actor: {
          id: String(userObjectId),
          name: user.name,
          avatarUrl: (user as any).avatar ?? undefined,
        },
      },
    });
  }

  return { left: true };
};

export interface AddMembersDirectItem {
  userId: string;
  isOrganizer?: boolean;
}

export interface AddMembersDirectResult {
  added: string[];
  skipped: { userId: string; reason: string }[];
  warnings: { userId: string; reason: string }[];
}

/**
 * Adiciona membros direto ao evento (sem convite/aceite). Só disponível se
 * settings.registration.allowDirectAdd estiver ligado — é uma capacidade
 * distinta de requireApproval (que governa só o autosserviço de
 * entry_request). Processa cada item independente: um item inválido não
 * derruba o lote inteiro.
 */
export const addMembersDirect = async (
  event: AcademicEvent,
  actingUserId: string,
  items: AddMembersDirectItem[],
): Promise<AddMembersDirectResult> => {
  if (!event.settings?.registration?.allowDirectAdd) {
    throw new ForbiddenError(
      "Adição direta de membros está desabilitada para este evento — use convite.",
    );
  }

  const added: string[] = [];
  const skipped: { userId: string; reason: string }[] = [];
  const warnings: { userId: string; reason: string }[] = [];

  for (const item of items) {
    const { userId, isOrganizer } = item;

    if (!Types.ObjectId.isValid(userId)) {
      skipped.push({ userId, reason: "ID de usuário inválido." });
      continue;
    }
    if (event.memberIds?.includes(userId)) {
      skipped.push({ userId, reason: "Já é membro do evento." });
      continue;
    }

    const target = await userRepo.findUserById(userId);
    if (!target || target.status !== "active") {
      skipped.push({ userId, reason: "Usuário não encontrado ou inativo." });
      continue;
    }

    const targetObjectId = new Types.ObjectId(userId);
    await eventMembersRepo.addMembersToEvent(event.id, [targetObjectId]);
    await eventMembersRepo.createEventMembership(event.id, targetObjectId, "direct_add");

    if (isOrganizer) {
      if (userCanBeEventOrganizer(target.role as any)) {
        await eventMembersRepo.addOrganizerToEvent(event.id, targetObjectId);
      } else {
        warnings.push({
          userId,
          reason:
            "Adicionado como membro comum — só usuários gerente/administrador podem ser organizadores.",
        });
      }
    }

    added.push(userId);
  }

  if (added.length > 0) {
    notifyMembersAdded(event, actingUserId, added).catch((err) => {
      console.error(
        "(addMembersDirect) Falha ao registrar activity/notificar/emitir socket:",
        err,
      );
    });
    // members (EventMainTask) pode ter virado true com essa adição.
    checkAndNotifyMainTaskProgress(event.id, actingUserId);
  }

  return { added, skipped, warnings };
};

export const notifyMembersAdded = async (
  event: AcademicEvent,
  actingUserId: string,
  addedUserIds: string[],
) => {
  const actingUser = await userRepo.findUserByUid(actingUserId);
  const actor = actingUser ? buildActivityActor(actingUser) : undefined;

  // entity.label precisa identificar quem foi adicionado, não o evento (o
  // evento já é o escopo da activity) — nome do único membro adicionado, ou
  // "Fulano e mais N" no caso de lote.
  const addedUsersById = await userRepo.findUsersByIdsLean(addedUserIds);
  const addedNames = addedUserIds
    .map((id) => addedUsersById.get(id)?.name)
    .filter((name): name is string => Boolean(name));
  const addedLabel =
    addedNames.length === 0
      ? event.name
      : addedNames.length === 1
        ? addedNames[0]
        : `${addedNames[0]} e mais ${addedNames.length - 1}`;

  await recordEventActivity({
    eventId: event.id,
    kind: "manage-user-added",
    scope: "manage-user",
    message: actor
      ? `${bold(actor.name)} adicionou ${addedUserIds.length} membro(s) ao evento ${bold(event.name)}.`
      : `${addedUserIds.length} membro(s) foram adicionados ao evento ${bold(event.name)}.`,
    entity: { type: "manage-user", label: addedLabel, avatarUrl: event.image?.url ?? null },
    actor,
  });

  for (const userId of addedUserIds) {
    await NotificationService.dispatchNotification({
      userId,
      title: "Você foi adicionado a um evento",
      message: `Você agora é membro de ${bold(event.name)}.`,
      type: "event",
      trigger: "event_member_added",
      content: {
        eventId: event.id,
        eventName: event.name,
        actor: actor
          ? { id: actor.id, name: actor.name, avatarUrl: actor.avatarUrl ?? undefined }
          : undefined,
      },
    });
  }

  emitEventMemberSocket(event.id, "member_added", actor?.id ?? actingUserId);
};
