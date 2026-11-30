// Consultas usadas por projectSlugBackfill.service (extraídas do service: só acesso a dados, sem regra).
import { ProjectModel } from "@domains/projects/models/project.model";
import { generateProjectSlug } from "@utils/helpers/generate/generateResourceSlug.helper";

export const findProjectsForBackfillMissingProjectSlugs = () =>
    ProjectModel.find({ isDeleted: { $ne: true }, slug: { $not: { $type: "string" } } })
        .select("_id name")
        .lean<{ _id: unknown; name?: string }[]>()
        .exec();

export const updateProjectForBackfillMissingProjectSlugs = (rowId: unknown, name: string | undefined) =>
    ProjectModel.updateOne({ _id: rowId }, { $set: { slug: generateProjectSlug(name ?? "") } }).exec();
