// Consultas usadas por eventProgressNotifications.service (extraídas do service: só acesso a dados, sem regra).
import { AcademicEventModel } from "../models/event.model";
import type { Types } from "mongoose";

export const findEventsForUnseenEventProgress = (eventIds: string[], CATCH_UP_EVENT_STATUSES: string[], userId: Types.ObjectId) =>
    AcademicEventModel.find({
        _id: { $in: eventIds },
        status: { $in: CATCH_UP_EVENT_STATUSES },
        $or: [{ memberIds: userId }, { organizerIds: userId }],
      })
        .select("_id")
        .lean();
