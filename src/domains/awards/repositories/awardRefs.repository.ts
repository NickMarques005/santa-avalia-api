import { Types } from "mongoose";
import { ProjectModel } from "@domains/projects/models/project.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentationProject.model";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { DisciplineModel } from "@domains/disciplines/models/discipline.model";
import type { AwardOwner } from "./award.repository";

/** Dados de fora do domínio que a premiação lê/grava (projetos, disciplinas e a divulgação da apresentação). */
const oid = (id: string) => new Types.ObjectId(id);

/** Slug e disciplinas dos projetos do evento (o resultado não traz esses campos). */
export const findEventProjectRefs = (projectIds: string[]) =>
  ProjectModel.find({ _id: { $in: projectIds.map(oid) } })
    .select("slug disciplineIds")
    .lean()
    .exec();

/** Quantos dos projetos informados são do dono. */
export const countOwnerProjects = (owner: AwardOwner, projectIds: string[]) =>
  owner.type === "event"
    ? ProjectModel.countDocuments({ _id: { $in: projectIds.map(oid) }, eventId: oid(owner.id) }).exec()
    : PresentationProjectModel.countDocuments({ _id: { $in: projectIds.map(oid) }, presentationId: oid(owner.id) }).exec();

/** Quantas das disciplinas informadas são do dono. */
export const countOwnerDisciplines = (owner: AwardOwner, disciplineIds: string[]) =>
  DisciplineModel.countDocuments({
    _id: { $in: disciplineIds.map(oid) },
    [owner.type === "event" ? "eventId" : "presentationId"]: owner.id,
  }).exec();

/** Marca a divulgação só se ainda não estiver divulgada (atômico): `false` = outra requisição chegou antes. */
export const claimPresentationAwardsPublished = async (presentationId: Types.ObjectId, at: Date): Promise<boolean> => {
  const result = await PresentationModel.updateOne({ _id: presentationId, awardsPublishedAt: null }, { $set: { awardsPublishedAt: at } }).exec();
  return result.modifiedCount > 0;
};

export const clearPresentationAwardsPublished = (presentationId: Types.ObjectId) =>
  PresentationModel.updateOne({ _id: presentationId }, { $set: { awardsPublishedAt: null } }).exec();
