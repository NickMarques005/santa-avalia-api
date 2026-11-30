// Consultas usadas por reportReady.service (extraídas do service: só acesso a dados, sem regra).
import { UserModel } from "@domains/users/models/user.model";

export const findUserForAnnounceReportReady = (ownerId: string) =>
    UserModel.findById(ownerId).select("name username avatar").lean().exec();
