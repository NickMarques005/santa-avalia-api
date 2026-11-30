import { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventMembershipModel } from "@domains/events/models/eventMembership.model";
import { DisciplineModel } from "@domains/disciplines/models/discipline.model";

export interface ProfileDisciplineRow {
  name: string;
  eventId: string;
}

/** Disciplinas (de evento, não apagadas) em que a pessoa consta como responsável acadêmica (`academicResponsibles.id`). */
export const findResponsibleDisciplines = (userId: Types.ObjectId): Promise<ProfileDisciplineRow[]> =>
  DisciplineModel.find({
    isTemplate: { $ne: true },
    isDeleted: { $ne: true },
    eventId: { $ne: null },
    "academicResponsibles.id": String(userId),
  })
    .select({ name: 1, eventId: 1 })
    .lean<ProfileDisciplineRow[]>()
    .exec();

export interface RecentMembershipRow {
  eventId: Types.ObjectId;
  joinedAt: Date;
}

/** Entradas mais recentes em eventos (auditoria de vínculo); vínculos antigos sem `joinedAt` ficam de fora. */
export const findRecentMemberships = (userId: Types.ObjectId, limit: number): Promise<RecentMembershipRow[]> =>
  EventMembershipModel.find({ userId, joinedAt: { $ne: null } })
    .sort({ joinedAt: -1 })
    .limit(limit)
    .select({ eventId: 1, joinedAt: 1 })
    .lean<RecentMembershipRow[]>()
    .exec();

export interface MilestoneEventRow {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  isMember: boolean;
  isOrganizer: boolean;
}

/** Nome/slug dos eventos e o vínculo ATUAL da pessoa (quem saiu do evento não gera marco de entrada). */
export const findMilestoneEvents = (userId: Types.ObjectId, eventIds: Types.ObjectId[]): Promise<MilestoneEventRow[]> =>
  AcademicEventModel.aggregate<MilestoneEventRow>([
    { $match: { _id: { $in: eventIds } } },
    {
      $project: {
        slug: 1,
        name: 1,
        isMember: { $in: [userId, { $ifNull: ["$memberIds", []] }] },
        isOrganizer: { $in: [userId, { $ifNull: ["$organizerIds", []] }] },
      },
    },
  ]).exec();
