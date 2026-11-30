// Consultas usadas por projectStatus.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "@domains/events/models/event.model";

export const findEventForProjectStatusResolver = (eventId: string) =>
    AcademicEventModel.findById(eventId).select("status").lean().exec();
