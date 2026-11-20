import { Types } from "mongoose";
import { AppEventItemResponse, MyEventItemResponse } from "../dtos/eventListing.dto";
import { CalendarEventItemResponse } from "../dtos/eventCalendar.dto";
import { FeaturedEventItemResponse } from "../dtos/eventFeatured.dto";
import { EventRolePermissions } from "@app-types/features/event/event.permissions.types";
import { isEventFinished } from "@app-types/features/event/event.structure.types";

// Evento encerrado/concluído/cancelado não aceita novos membros, mesmo com inscrições habilitadas.
export const isRegistrationOpen = (reg: { enabled?: boolean } | null | undefined, status: string | null | undefined): boolean =>
  reg?.enabled === true && !isEventFinished(status) && status !== "cancelled";

/** Depois de publicado, quem entra por conta própria sempre passa pela aprovação da organização. */
export const requiresJoinApproval = (reg: { requireApproval?: boolean } | null | undefined, isPublished: boolean | null | undefined): boolean =>
  reg?.requireApproval === true || isPublished === true;

function toStringId(id: unknown): string {
  return String(id);
}

function isInObjectIdArray(arr: unknown[], userObjectId: Types.ObjectId): boolean {
  const target = userObjectId.toString();
  return arr.some((id) => toStringId(id) === target);
}

function resolvePermissions(
  doc: any,
  userObjectId: Types.ObjectId,
  userRole: string
): Partial<EventRolePermissions> | null {
  const isOrganizer = isInObjectIdArray(doc.organizerIds ?? [], userObjectId);
  if (isOrganizer) {
    return {
      canEditEvent: true,
      canManageMembers: true,
      canPublish: true,
      canManageSettings: true,
      canExportData: true,
    };
  }

  const isMember = isInObjectIdArray(doc.memberIds ?? [], userObjectId);
  if (!isMember) return null;

  return (doc.settings?.roles as any)?.[userRole] ?? {};
}

export function mapToFeaturedEventItem(
  doc: any,
  userObjectId?: Types.ObjectId,
  projectCounts?: Map<string, number>,
): FeaturedEventItemResponse {
  const reg = doc.settings?.registration;
  const isOpenForRegistration = isRegistrationOpen(reg, doc.status);
  const allowsDirectJoin = isOpenForRegistration && !requiresJoinApproval(reg, doc.isPublished);
  const maxParticipants = reg?.maxParticipants ?? null;
  const memberCount = (doc.memberIds ?? []).length;
  const availableVacancies =
    maxParticipants != null ? Math.max(0, maxParticipants - memberCount) : null;
  const isUserMember = userObjectId
    ? isInObjectIdArray(doc.memberIds ?? [], userObjectId)
    : false;

  return {
    id: toStringId(doc._id),
    name: doc.name,
    slug: doc.slug,
    status: doc.status,
    imageUrl: doc.image?.url ?? null,
    startDate: doc.period?.startDate ?? null,
    endDate: doc.period?.endDate ?? null,
    locationName: doc.location?.name ?? null,
    projectCount: projectCounts?.get(String(doc._id)) ?? 0,
    memberCount,
    shortDescription: doc.shortDescription ?? null,
    isPublished: doc.isPublished ?? false,
    isOpenForRegistration,
    availableVacancies,
    allowsDirectJoin,
    isUserMember,
  };
}

export function mapToMyEventItem(
  doc: any,
  userObjectId?: Types.ObjectId,
  userRole?: string,
  savedEventIds?: Set<string>,
  projectCounts?: Map<string, number>,
  evaluationProgress?: Map<string, { completed: number; total: number }>,
): MyEventItemResponse {
  const base = mapToAppEventItem(doc, userObjectId, userRole, savedEventIds, projectCounts);

  let alertType: "upcoming_soon" | null = null;
  if (doc.status === "upcoming" && doc.period?.startDate) {
    const diffDays =
      (new Date(`${doc.period.startDate}T00:00:00`).getTime() - Date.now()) /
      86_400_000;
    if (diffDays >= 0 && diffDays <= 7) alertType = "upcoming_soon";
  }

  return { ...base, alertType, evaluationProgress: evaluationProgress?.get(String(doc._id)) };
}

export function mapToCalendarEventItem(
  doc: any,
  userObjectId?: Types.ObjectId,
): CalendarEventItemResponse {
  const isUserOrganizer = userObjectId
    ? isInObjectIdArray(doc.organizerIds ?? [], userObjectId)
    : false;

  return {
    id: toStringId(doc._id),
    name: doc.name,
    slug: doc.slug,
    status: doc.status,
    isPublished: doc.isPublished ?? false,
    period: doc.period ?? null,
    imageUrl: doc.image?.url ?? null,
    locationName: doc.location?.name ?? null,
    isUserOrganizer,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export function mapToAppEventItem(
  doc: any,
  userObjectId?: Types.ObjectId,
  userRole?: string,
  savedEventIds?: Set<string>,
  projectCounts?: Map<string, number>,
): AppEventItemResponse {
  const memberIds: unknown[] = doc.memberIds ?? [];
  const memberCount = memberIds.length;
  const projectCount = projectCounts?.get(String(doc._id)) ?? 0;

  const isEventMember = userObjectId
    ? isInObjectIdArray(memberIds, userObjectId)
    : false;
  const isUserOrganizer = userObjectId
    ? isInObjectIdArray(doc.organizerIds ?? [], userObjectId)
    : false;

  const reg = doc.settings?.registration;
  const isOpenForRegistration = isRegistrationOpen(reg, doc.status);
  const allowsDirectJoin = isOpenForRegistration && !requiresJoinApproval(reg, doc.isPublished);

  const perms =
    userObjectId && userRole
      ? resolvePermissions(doc, userObjectId, userRole)
      : isUserOrganizer
        ? ({
            canEditEvent: true,
            canManageMembers: true,
            canPublish: true,
            canManageSettings: true,
            canExportData: true,
          } as Partial<EventRolePermissions>)
        : null;

  return {
    id: toStringId(doc._id),
    name: doc.name,
    slug: doc.slug,
    status: doc.status,
    isPublished: doc.isPublished ?? false,
    imageUrl: doc.image?.url ?? null,
    startDate: doc.period?.startDate ?? null,
    endDate: doc.period?.endDate ?? null,
    locationName: doc.location?.name ?? null,
    projectCount,
    memberCount,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
    isUserOrganizer,
    isEventMember,
    canEditEvent: perms?.canEditEvent,
    canManageMembers: perms?.canManageMembers,
    canPublish: perms?.canPublish,
    canManageSettings: perms?.canManageSettings,
    canExportData: perms?.canExportData,
    allowsDirectJoin,
    isOpenForRegistration,
    isArchived: doc.isArchived ?? false,
    archivedAt: doc.archivedAt ? new Date(doc.archivedAt).toISOString() : null,
    isSaved: savedEventIds ? savedEventIds.has(toStringId(doc._id)) : false,
  };
}
