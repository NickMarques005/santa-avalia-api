// Consultas usadas por evaluationLiveActivity.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "@domains/events/models/event.model";

export const findEventForRecordAllEvaluationsCompletedIfDone = (eventId: string) =>
    AcademicEventModel.findById(eventId).select("name status").lean().exec();
