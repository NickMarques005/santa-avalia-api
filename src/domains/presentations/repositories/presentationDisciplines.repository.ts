// Consultas usadas por presentationDisciplines.service (extraídas do service: só acesso a dados, sem regra).
import { PresentationProjectModel } from "../models/presentationProject.model";
import { Types } from "mongoose";

export const updatePresentationProjectsForDeletePresentationDiscipline = (presentationId: string, disciplineId: string) =>
    PresentationProjectModel.updateMany(
        { presentationId: new Types.ObjectId(presentationId) },
        { $pull: { disciplineIds: new Types.ObjectId(disciplineId) } },
      ).exec();

export const countPresentationProjectsForSetPresentationDisciplineProjects = (projectOids: Types.ObjectId[], presentationOid: Types.ObjectId) =>
    PresentationProjectModel.countDocuments({ _id: { $in: projectOids }, presentationId: presentationOid }).exec();

export const updatePresentationProjectsForSetPresentationDisciplineProjects = (projectOids: Types.ObjectId[], presentationOid: Types.ObjectId, disciplineOid: Types.ObjectId) =>
    PresentationProjectModel.updateMany(
              { _id: { $in: projectOids }, presentationId: presentationOid },
              { $addToSet: { disciplineIds: disciplineOid } },
            ).exec();

export const updatePresentationProjectsForSetPresentationDisciplineProjects2 = (projectOids: Types.ObjectId[], presentationOid: Types.ObjectId, disciplineOid: Types.ObjectId) =>
    PresentationProjectModel.updateMany(
          { _id: { $nin: projectOids }, presentationId: presentationOid },
          { $pull: { disciplineIds: disciplineOid } },
        ).exec();
