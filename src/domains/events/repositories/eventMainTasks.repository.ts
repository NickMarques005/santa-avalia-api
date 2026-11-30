// Consultas usadas por eventMainTasks.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "../models/event.model";

export const updateEventForCheckAndNotifyMainTaskProgress = (eventId: string, key: string) =>
    AcademicEventModel.findOneAndUpdate(
            { _id: eventId, completedMainTasks: { $ne: key } },
            { $addToSet: { completedMainTasks: key } },
          );

export const updateEventForCheckAndNotifyMainTaskProgress2 = (eventId: string, phase: number) =>
    AcademicEventModel.findOneAndUpdate(
            { _id: eventId, completedMainPhases: { $ne: phase } },
            { $addToSet: { completedMainPhases: phase } },
          );

export const existsEventForCheckMainTaskProgressIfPending = (eventId: string, key: string) =>
    AcademicEventModel.exists({ _id: eventId, completedMainTasks: key });
