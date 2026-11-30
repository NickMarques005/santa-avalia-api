// Consultas usadas por projectAuthors.service (extraídas do service: só acesso a dados, sem regra).
import { ProjectModel } from "@domains/projects/models/project.model";
import { Types } from "mongoose";
import { UserModel } from "@domains/users/models/user.model";

export const findProjectsForFindProjectAuthorsByEvent = (eventId: string) =>
    ProjectModel.find({ eventId: new Types.ObjectId(eventId), isPublished: true, isDeleted: { $ne: true } })
        .select("name slug groupMembers.email")
        .lean()
        .exec();

export const findUsersForFindProjectAuthorsByEvent = (emails: string[]) =>
    UserModel.find({
        email: { $in: emails },
        isDeleted: { $ne: true },
        isAnonymized: { $ne: true },
      })
        .collation({ locale: "en", strength: 2 })
        .select("email")
        .lean()
        .exec();
