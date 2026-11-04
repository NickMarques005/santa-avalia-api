import { Types } from "mongoose";
import * as savedEventRepo from "../repositories/savedEvent.repository";
import * as eventCoreRepo from "../repositories/eventCore.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { BadRequestError, ForbiddenError, NotFoundError } from "@utils/errors";
import { mapToMyEventItem } from "../helpers/eventItemMapper.helper";
import { countProjectsByEventIds } from "../../projects/repositories/project.repository";

const resolveUserObjectId = async (uid: string): Promise<Types.ObjectId> => {
  const user = await userRepo.findUserByUid(uid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  return user._id as Types.ObjectId;
};

/**
 * Regra de visibilidade — mesma usada em buildAvailableEventsQuery
 * (eventAvailable.repository.ts): evento listado (public/internal) OU
 * usuário já é membro. Salvar não depende de papel, só de visibilidade.
 */
const assertEventIsVisible = (event: any, userObjectId: Types.ObjectId) => {
  const visibility = event.settings?.visibility;
  const isListed = visibility === "public" || visibility === "internal";
  const isMember = (event.memberIds ?? []).some(
    (id: unknown) => String(id) === String(userObjectId),
  );
  if (!isListed && !isMember) {
    throw new ForbiddenError("Você não tem acesso a este evento.");
  }
};

export const saveEvent = async (eventId: string, uid: string) => {
  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("ID inválido.");

  const [event, userObjectId] = await Promise.all([
    eventCoreRepo.findEventById(eventId),
    resolveUserObjectId(uid),
  ]);
  if (!event || (event as any).isDeleted) {
    throw new NotFoundError("Evento não encontrado.");
  }
  assertEventIsVisible(event, userObjectId);

  await savedEventRepo.saveEvent(userObjectId, new Types.ObjectId(eventId));
};

export const unsaveEvent = async (eventId: string, uid: string) => {
  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("ID inválido.");

  const userObjectId = await resolveUserObjectId(uid);
  await savedEventRepo.unsaveEvent(userObjectId, new Types.ObjectId(eventId));
};

export const listSavedEvents = async (uid: string, page = 1, limit = 10) => {
  const user = await userRepo.findUserByUid(uid);
  if (!user) return { events: [], total: 0, page, limit, totalPages: 0 };

  const userObjectId = user._id as Types.ObjectId;
  const userRole = (user as any).role as string | undefined;

  const result = await savedEventRepo.findSavedEventsPaginated(userObjectId, page, limit);
  // Todo evento retornado aqui já está salvo por definição — isSaved sempre true.
  const savedIds = new Set(result.events.map((doc: any) => String(doc._id)));

  const projectCounts = await countProjectsByEventIds(result.events.map((doc: any) => doc._id));
  const events = result.events.map((doc) =>
    mapToMyEventItem(doc, userObjectId, userRole, savedIds, projectCounts),
  );

  return { ...result, events };
};
