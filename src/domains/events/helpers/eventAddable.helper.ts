import { Types } from "mongoose";

/**
 * Eventos onde o visitante pode adicionar/convidar um usuário (GET /events/me/addable).
 * Elegível = evento ativo (não excluído/arquivado/terminado) em que o visitante é organizador ou tem
 * `canManageMembers` no papel dele — a mesma regra das rotas POST /:id/members e /invitations/entry-invite.
 */

export type AddableBlockedReason = "already_member" | "pending_invite" | "pending_request";

export interface AddableEventItem {
  id: string;
  name: string;
  imageUrl: string | null;
  startDate: string | null;
  endDate: string | null;
  status: string;
  /** `direct` = adiciona na hora (settings.registration.allowDirectAdd); `invite` = envia convite. */
  mode: "direct" | "invite";
  /** Motivo de não dar pra escolher este evento agora; `null` = disponível. */
  blockedReason: AddableBlockedReason | null;
}

/** Eventos encerrados/concluídos/cancelados não aceitam mais membros (requireEventNotFinished). */
const FINISHED_STATUSES = ["closed", "completed", "cancelled"];

// O papel vira parte de uma chave de campo do Mongo — só aceita o formato de um identificador.
const ROLE_KEY_PATTERN = /^[A-Za-z0-9_-]+$/;

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const buildAddableEventsFilter = (
  viewerId: Types.ObjectId,
  viewerRole: string | undefined,
  search?: string,
): Record<string, unknown> => {
  const asManager =
    viewerRole && ROLE_KEY_PATTERN.test(viewerRole)
      ? [{ memberIds: viewerId, [`settings.roles.${viewerRole}.canManageMembers`]: true }]
      : [];

  const filter: Record<string, unknown> = {
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
    status: { $nin: FINISHED_STATUSES },
    $or: [{ organizerIds: viewerId }, ...asManager],
  };

  const term = search?.trim();
  if (term) filter.name = { $regex: escapeRegex(term), $options: "i" };

  return filter;
};

export const toAddableEventItem = (
  doc: any,
  targetId: string,
  pendingByEventId: Map<string, "pending_invite" | "pending_request">,
): AddableEventItem => {
  const id = String(doc._id);
  const isMember = (doc.memberIds ?? []).some((memberId: unknown) => String(memberId) === targetId);

  return {
    id,
    name: doc.name,
    imageUrl: doc.image?.url ?? null,
    startDate: doc.period?.startDate || null,
    endDate: doc.period?.endDate || null,
    status: doc.status,
    mode: doc.settings?.registration?.allowDirectAdd ? "direct" : "invite",
    blockedReason: isMember ? "already_member" : (pendingByEventId.get(id) ?? null),
  };
};
