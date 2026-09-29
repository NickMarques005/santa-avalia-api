import { Request, Response, NextFunction } from "express";
import { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { asyncHandler } from "@utils/handlers/async/asyncHandler";
import { handleError } from "@utils/handlers/response/responseHandler";

/**
 * Middleware que carrega o evento da rota e injeta em req.event.
 * Le :eventId ou :id dos params (aceita ambos).
 * Popula members com dados compactos (id, uid, name, avatar, role).
 * Retorna 404 se nao encontrado, 410 se soft-deleted.
 * Controllers e services reutilizam req.event sem nova query.
 */
export const loadEvent = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const eventId = req.params.eventId ?? req.params.id;

    if (!eventId || !Types.ObjectId.isValid(eventId)) {
      return handleError({ res, status: 400, error: "ID de evento inválido." });
    }

    const eventDoc = await AcademicEventModel.findById(eventId)
      .populate({ path: "memberIds", select: "_id uid name avatar role" })
      .lean()
      .exec();

    if (!eventDoc) {
      return handleError({ res, status: 404, error: "Evento não encontrado." });
    }

    if ((eventDoc as any).isDeleted === true) {
      return handleError({ res, status: 410, error: "Este evento foi removido." });
    }

    // Set de _id strings dos organizers para marcacao rapida
    const organizerIdSet = new Set<string>(
      ((eventDoc as any).organizerIds ?? []).map((id: any) => String(id))
    );

    // Converte memberIds populados em EventMember[]
    const members = ((eventDoc as any).memberIds ?? []).map((m: any) => {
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

    // Monta o objeto de evento com ids convertidos e members populados.
    // _id/__v são descartados aqui — id já foi calculado acima, e o client
    // nunca deve receber os campos internos do Mongoose.
    const { _id, __v, ...eventFields } = eventDoc as any;
    req.event = {
      ...eventFields,
      id: String(_id),
      organizerIds: (eventFields.organizerIds ?? []).map((id: any) => String(id)),
      memberIds: members.map((m: any) => m.id),
      members,
      organizers: members.filter((m: any) => m.isOrganizer),
    };

    return next();
  }
);
