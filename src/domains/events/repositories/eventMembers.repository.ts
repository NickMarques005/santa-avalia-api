import { Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { EventMembershipModel } from "../models/eventMembership.model";
import { UserModel } from "@domains/users/models/user.model";

/** Ids (string) de todos os eventos em que o usuário é membro — usado pra agregar forms `event` cross-evento ("De Projeto" em Meus Formulários). */
export const findEventIdsForMember = async (userObjectId: Types.ObjectId): Promise<string[]> => {
  const events = await AcademicEventModel.find({ memberIds: userObjectId, isDeleted: { $ne: true } })
    .select("_id")
    .lean()
    .exec();
  return events.map((e) => String(e._id));
};

/** Adiciona usuarios ao memberIds (evita duplicatas com $addToSet). */
export const addMembersToEvent = async (
  eventId: string | Types.ObjectId,
  userIds: Types.ObjectId[]
) => {
  return AcademicEventModel.findByIdAndUpdate(
    eventId,
    { $addToSet: { memberIds: { $each: userIds } } },
    { new: true }
  ).exec();
};

/** Remove usuario de memberIds e organizerIds do evento. */
export const removeMemberFromEvent = async (
  eventId: string | Types.ObjectId,
  userId: Types.ObjectId
) => {
  return AcademicEventModel.findByIdAndUpdate(
    eventId,
    { $pull: { memberIds: userId, organizerIds: userId } },
    { new: true }
  ).exec();
};

/** Promove usuario a organizer (deve ja ser membro). */
export const addOrganizerToEvent = async (
  eventId: string | Types.ObjectId,
  userId: Types.ObjectId
) => {
  return AcademicEventModel.findByIdAndUpdate(
    eventId,
    { $addToSet: { organizerIds: userId } },
    { new: true }
  ).exec();
};

/** Remove usuario de organizerIds (mantem em memberIds). */
export const removeOrganizerFromEvent = async (
  eventId: string | Types.ObjectId,
  userId: Types.ObjectId
) => {
  return AcademicEventModel.findByIdAndUpdate(
    eventId,
    { $pull: { organizerIds: userId } },
    { new: true }
  ).exec();
};

// ─────────────────────────────────────────────────────────────────────────
// EventMembership — auditoria de vínculo (joinedAt/joinMethod)
// ─────────────────────────────────────────────────────────────────────────

/** Upsert idempotente — chamado toda vez que alguém vira membro. */
export const createEventMembership = async (
  eventId: string | Types.ObjectId,
  userId: Types.ObjectId,
  joinMethod: "entry_request" | "entry_invite" | "direct_add",
) => {
  return EventMembershipModel.findOneAndUpdate(
    { eventId, userId },
    { $setOnInsert: { eventId, userId, joinedAt: new Date(), joinMethod } },
    { upsert: true, new: true },
  ).exec();
};

/** Chamado junto de removeMemberFromEvent — evita registro órfão/stale se a pessoa reentrar depois. */
export const deleteEventMembership = async (
  eventId: string | Types.ObjectId,
  userId: Types.ObjectId,
) => {
  return EventMembershipModel.deleteOne({ eventId, userId }).exec();
};

// ─────────────────────────────────────────────────────────────────────────
// Listagem paginada de membros — diferente do loadEvent (que popula tudo,
// sem paginação, só pra checagem de permissão)
// ─────────────────────────────────────────────────────────────────────────

export type FindEventMembersOpts = {
  page?: number;
  limit?: number;
  search?: string;
  role?: string;
  roles?: string[];
};

/** Membros por categoria (role de usuário, ou "organizador" — exclusivas entre si). */
export type EventMemberCounts = Record<string, number>;

export const findEventMembersPaginated = async (
  eventId: string | Types.ObjectId,
  memberIds: Types.ObjectId[],
  organizerIdSet: Set<string>,
  opts: FindEventMembersOpts,
) => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(Math.max(1, opts.limit ?? 20), 100);
  const skip = (page - 1) * limit;

  const organizerObjectIds = [...organizerIdSet]
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));

  // base = todos os membros (+ busca). Os contadores usam só isso, pra que os
  // chips de filtro não mudem de número ao serem selecionados.
  const base: Record<string, any> = { _id: { $in: memberIds } };
  if (opts.search?.trim()) {
    const escaped = opts.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, "i");
    base.$or = [{ name: re }, { email: re }, { username: re }];
  }

  const query: Record<string, any> = { ...base };
  if (opts.role) query.role = opts.role;

  // `roles`: OR entre categorias; organizador não casa com o role de usuário.
  const selected = new Set(opts.roles ?? []);
  const roleClauses: Record<string, any>[] = [];
  if (selected.has("organizador")) {
    roleClauses.push({ _id: { $in: organizerObjectIds } });
  }
  const userRoles = [...selected].filter((k) => k !== "organizador");
  if (userRoles.length) {
    roleClauses.push({ role: { $in: userRoles }, _id: { $nin: organizerObjectIds } });
  }
  const finalQuery = roleClauses.length
    ? { $and: [query, { $or: roleClauses }] }
    : query;

  const [users, total, countRows] = await Promise.all([
    UserModel.find(finalQuery)
      .select("_id uid name username avatar role")
      .sort({ name: 1, _id: 1 }) // _id como desempate: paginação estável com nomes repetidos
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    UserModel.countDocuments(finalQuery).exec(),
    UserModel.aggregate<{ _id: string | null; count: number }>([
      { $match: base },
      {
        $group: {
          _id: { $cond: [{ $in: ["$_id", organizerObjectIds] }, "organizador", "$role"] },
          count: { $sum: 1 },
        },
      },
    ]).exec(),
  ]);

  const counts: EventMemberCounts = Object.fromEntries(
    countRows.filter((r) => r._id).map((r) => [r._id as string, r.count]),
  );

  const userIds = users.map((u) => u._id as Types.ObjectId);
  const memberships = userIds.length
    ? await EventMembershipModel.find({ eventId, userId: { $in: userIds } }).lean().exec()
    : [];
  const membershipByUserId = new Map(
    memberships.map((m) => [String(m.userId), m]),
  );

  const items = users.map((u: any) => {
    const membership = membershipByUserId.get(String(u._id));
    return {
      id: String(u._id),
      uid: u.uid,
      name: u.name,
      username: u.username,
      avatar: u.avatar ?? null,
      role: u.role,
      isOrganizer: organizerIdSet.has(String(u._id)),
      joinedAt: membership?.joinedAt ? membership.joinedAt.toISOString() : null,
      joinMethod: membership?.joinMethod ?? null,
    };
  });

  return { items, total, page, limit, totalPages: Math.ceil(total / limit), counts };
};

/** O usuário (ObjectId) é membro do evento não excluído? */
export const isEventMember = async (eventId: string | Types.ObjectId, userOid: Types.ObjectId): Promise<boolean> =>
  !!(await AcademicEventModel.exists({ _id: eventId, memberIds: userOid, isDeleted: { $ne: true } }).exec());
