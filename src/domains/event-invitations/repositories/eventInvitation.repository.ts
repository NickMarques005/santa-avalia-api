import { Types } from "mongoose";
import { EventInvitationModel, EventInvitationDocument } from "../models/eventInvitation.model";
import { EventInvitationType } from "../types/eventInvitation.types";
import { UserModel } from "@domains/users/models/user.model";

interface CompactInvitationUser {
  id: string;
  name: string;
  avatar: string | null;
}

/**
 * requesterId/targetId vêm populados (ref: "User", select name/avatar) —
 * mapeia pro shape final: mantém os ids como string (compat) e adiciona
 * requester/target denormalizados pra UI não precisar de lookup à parte.
 */
function mapInvitationDoc(doc: any) {
  const requesterDoc = doc.requesterId;
  const targetDoc = doc.targetId;

  const requester: CompactInvitationUser | null =
    requesterDoc && typeof requesterDoc === "object"
      ? { id: String(requesterDoc._id), name: requesterDoc.name, avatar: requesterDoc.avatar ?? null }
      : null;
  const target: CompactInvitationUser | null =
    targetDoc && typeof targetDoc === "object"
      ? { id: String(targetDoc._id), name: targetDoc.name, avatar: targetDoc.avatar ?? null }
      : null;

  return {
    id: String(doc._id),
    eventId: String(doc.eventId),
    type: doc.type,
    requesterId: requester?.id ?? String(requesterDoc ?? ""),
    requester,
    targetId: target?.id ?? (targetDoc ? String(targetDoc) : null),
    target,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
    expiresAt: doc.expiresAt instanceof Date ? doc.expiresAt.toISOString() : doc.expiresAt,
  };
}

export const createInvitation = async (data: Partial<EventInvitationDocument>) => {
  return EventInvitationModel.create(data);
};

export const findInvitationById = async (id: string | Types.ObjectId) => {
  return EventInvitationModel.findById(id).exec();
};

export const findPendingEntryInviteByTarget = async (
  eventId: Types.ObjectId,
  targetId: Types.ObjectId,
) => {
  return EventInvitationModel.findOne({ eventId, targetId, type: "entry_invite" }).exec();
};

export const findPendingEntryRequestByRequester = async (
  eventId: Types.ObjectId,
  requesterId: Types.ObjectId,
) => {
  return EventInvitationModel.findOne({ eventId, requesterId, type: "entry_request" }).exec();
};

/**
 * Convite de entrada (alvo) ou solicitação de entrada (solicitante) pendentes do usuário, nos eventos dados.
 * Um registro por convite/solicitação — o TTL de expiresAt remove os vencidos.
 */
export const findPendingEntriesForUserInEvents = async (
  eventIds: Types.ObjectId[],
  userId: Types.ObjectId,
) => {
  return EventInvitationModel.find({
    eventId: { $in: eventIds },
    $or: [
      { type: "entry_invite", targetId: userId },
      { type: "entry_request", requesterId: userId },
    ],
  })
    .select("eventId type")
    .lean()
    .exec();
};

export const deleteInvitationById = async (id: string | Types.ObjectId) => {
  return EventInvitationModel.findByIdAndDelete(id).exec();
};

export const updateInvitationExpiry = async (id: string | Types.ObjectId, expiresAt: Date) => {
  return EventInvitationModel.findByIdAndUpdate(id, { expiresAt }, { new: true }).exec();
};

export const findPaginatedByEvent = async (
  eventId: string | Types.ObjectId,
  opts: { type?: EventInvitationType; page?: number; limit?: number; search?: string },
) => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(Math.max(1, opts.limit ?? 20), 100);
  const skip = (page - 1) * limit;

  const query: Record<string, any> = { eventId };
  if (opts.type) query.type = opts.type;

  if (opts.search?.trim()) {
    // EventInvitation não guarda nome — resolve os ids de usuário que batem
    // no nome primeiro (mesmo approach que um $lookup faria, sem agregação).
    const escaped = opts.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, "i");
    const matchingUsers = await UserModel.find({ name: re }).select("_id").lean().exec();
    const idList = matchingUsers.map((u) => u._id);
    query.$or = [{ requesterId: { $in: idList } }, { targetId: { $in: idList } }];
  }

  const [docs, total] = await Promise.all([
    EventInvitationModel.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate({ path: "requesterId", select: "_id name avatar" })
      .populate({ path: "targetId", select: "_id name avatar" })
      .lean()
      .exec(),
    EventInvitationModel.countDocuments(query).exec(),
  ]);

  const items = docs.map(mapInvitationDoc);

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/** Usada pelo worker de limpeza periódica. */
export const deleteExpiredInvitations = async () => {
  return EventInvitationModel.deleteMany({ expiresAt: { $lt: new Date() } }).exec();
};
