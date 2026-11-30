// Consultas usadas por eventLifecycleNotifications.service (extraídas do service: só acesso a dados, sem regra).
import { ProjectModel } from "@domains/projects/models/project.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";

export const countProjectsForNotifyEventCompleted = (eventEventId: string) =>
    ProjectModel.countDocuments({ eventId: eventEventId });

export const countEvaluationsForNotifyEventCompleted = (eventEventId: string) =>
    EvaluationModel.countDocuments({ eventId: eventEventId, status: "completed" });
