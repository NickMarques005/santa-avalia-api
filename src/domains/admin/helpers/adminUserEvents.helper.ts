// src/domains/admin/helpers/adminUserEvents.helper.ts
import { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { CompactRecentEventItem } from "@app-types/features/event/event.item.types";

/**
 * Busca os eventos recentes de um usuário (como organizer ou member)
 * Retorna no máximo `maxEvents` eventos, ordenados por data de início (mais recente primeiro)
 * 
 * @param userId - ID do usuário (_id do MongoDB)
 * @param maxEvents - Número máximo de eventos a retornar (padrão: 3)
 * @returns Array de eventos recentes com informações resumidas
 */
export const findRecentEventsByUserId = async (
  userId: string,
  maxEvents: number = 3
): Promise<CompactRecentEventItem[]> => {
  if (!userId || !Types.ObjectId.isValid(userId)) {
    return [];
  }

  try {
    const userObjectId = new Types.ObjectId(userId);

    // Busca eventos onde o usuário é organizer ou member
    const events = await AcademicEventModel.find({
      $or: [
        { organizerIds: userObjectId },
        { memberIds: userObjectId },
      ],
      isDeleted: { $ne: true }, // Ignora eventos deletados
    })
      .select("name slug status period.startDate organizerIds")
      .sort({ "period.startDate": -1 }) // Mais recentes primeiro
      .limit(maxEvents)
      .lean()
      .exec();

    return events.map((event) => ({
      id: event._id.toString(),
      name: event.name,
      slug: event.slug,
      avatar: event.image?.url
    }));
  } catch (error) {
    console.error(
      `[adminUserEvents] Erro ao buscar eventos recentes para userId ${userId}:`,
      error
    );
    return [];
  }
};