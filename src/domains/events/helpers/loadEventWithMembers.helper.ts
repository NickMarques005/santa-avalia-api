import { Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { AcademicEvent, EventMember } from "@app-types/features/event/event.types";

/**
 * Mesma consulta/formatação de evento que `loadEvent.middleware.ts` monta em
 * `req.event`, mas como função pura reaproveitável fora do ciclo
 * request/response — usada quando um endpoint precisa checar permissão em
 * N eventos vindos do body (não de `:eventId`), onde o middleware não se
 * aplica. Retorna `null` se o evento não existe ou foi soft-deleted.
 */
export const getEventWithMembers = async (eventId: string): Promise<AcademicEvent | null> => {
  if (!Types.ObjectId.isValid(eventId)) return null;

  const eventDoc = await AcademicEventModel.findById(eventId)
    .populate({ path: "memberIds", select: "_id uid name avatar role" })
    .lean()
    .exec();

  if (!eventDoc || (eventDoc as any).isDeleted === true) return null;

  const organizerIdSet = new Set<string>(
    ((eventDoc as any).organizerIds ?? []).map((id: any) => String(id)),
  );

  const members: EventMember[] = ((eventDoc as any).memberIds ?? []).map((m: any) => {
    const mongoId = String(m._id ?? m.id ?? "");
    return {
      id: mongoId,
      uid: m.uid ?? "",
      name: m.name ?? "",
      avatar: m.avatar ?? null,
      role: m.role ?? "",
      isOrganizer: organizerIdSet.has(mongoId),
    };
  });

  const { _id, __v, ...eventFields } = eventDoc as any;
  return {
    ...eventFields,
    id: String(_id),
    organizerIds: (eventFields.organizerIds ?? []).map((id: any) => String(id)),
    memberIds: members.map((m) => m.id),
    members,
    organizers: members.filter((m) => m.isOrganizer),
  } as AcademicEvent;
};
