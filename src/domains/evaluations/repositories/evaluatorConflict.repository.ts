// Consultas usadas por evaluatorConflict.service (extraídas do service: só acesso a dados, sem regra).
import { UserModel } from "@domains/users/models/user.model";
import { ProjectModel } from "@domains/projects/models/project.model";

export const findUsersForEmailsByUserId = (userIds: string[]) =>
    UserModel.find({ _id: { $in: userIds } })
            .select("email")
            .lean()
            .exec();

export const findProjectsForConflictedPairs = (projectIds: string[]) =>
    ProjectModel.find({ _id: { $in: projectIds } })
                .select("groupMembers.email")
                .lean()
                .exec();

export const findProjectForAssertEvaluatorNotInProjectGroup = (projectId: string) =>
    ProjectModel.findById(projectId).select("name groupMembers.email").lean().exec();
