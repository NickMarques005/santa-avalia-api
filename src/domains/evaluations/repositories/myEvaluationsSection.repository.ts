// Consultas usadas por myEvaluationsSection.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "../models/evaluation.model";
import type { Types } from "mongoose";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormModel } from "@domains/forms/models/form.model";
import { AcademicEventModel } from "@domains/events/models/event.model";

export const findEvaluationsForMyEvaluationsSection = (selfId: Types.ObjectId) =>
    EvaluationModel.find({ evaluatorId: selfId, contextType: "event", discarded: { $ne: true } }).lean().exec();

export const findProjectsForMyEvaluationsSection = (uniqueValue: string[]) =>
    ProjectModel.find({ _id: { $in: uniqueValue } }).select("name image.url").lean().exec();

export const findFormsForMyEvaluationsSection = (uniqueValue: string[]) =>
    FormModel.find({ _id: { $in: uniqueValue } }).select("title sections").lean().exec();

export const findEventsForMyEvaluationsSection = (uniqueValue: string[]) =>
    AcademicEventModel.find({ _id: { $in: uniqueValue } })
          .select("name status isDeleted isArchived effectiveStartAt effectiveEndAt extendedEndAt")
          .lean()
          .exec();
