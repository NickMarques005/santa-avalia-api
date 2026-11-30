// Consultas usadas por userRole.service (extraídas do service: só acesso a dados, sem regra).
import { UserModel } from "../models/user.model";

export const findUserForUserRoleByUid = (uid: string) =>
    UserModel.findOne({ uid, isDeleted: false })
        .select("role status")
        .lean();
