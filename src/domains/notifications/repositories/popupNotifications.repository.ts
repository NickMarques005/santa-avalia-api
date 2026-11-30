// Consultas usadas por popupNotifications.service (extraídas do service: só acesso a dados, sem regra).
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import type { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { UserModel } from "@domains/users/models/user.model";

export const findPresentationsForUnseenPopups = (presentationIds: Set<string>, userId: Types.ObjectId) =>
    PresentationModel.find({
              _id: { $in: [...presentationIds] },
              isDeleted: { $ne: true },
              $or: [{ creatorId: userId }, { "participants.userId": userId }],
            })
              .select("status")
              .lean();

export const findEventsForUnseenPopups = (eventIds: Set<string>) =>
    AcademicEventModel.find({ _id: { $in: [...eventIds] }, isDeleted: { $ne: true } }).select("status").lean();

export const findUserForUnseenPopups = (userId: Types.ObjectId) =>
    UserModel.findById(userId).select("role").lean();
