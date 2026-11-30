// Consultas usadas por reportStatus.service (extraídas do service: só acesso a dados, sem regra).
import { UserModel } from "@domains/users/models/user.model";
import type { Types } from "mongoose";

export const findUserForAssertCanAccessReport = (requesterUid: string) =>
    UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();

export const findUserForReportStatus = (createdBy: Types.ObjectId) =>
    UserModel.findById(createdBy).select("name").lean().exec();
