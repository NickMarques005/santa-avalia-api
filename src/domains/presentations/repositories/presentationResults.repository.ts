// Consultas usadas por presentationResults.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { UserModel } from "@domains/users/models/user.model";
import { PresentationProjectModel } from "../models/presentationProject.model";
import { Types } from "mongoose";

export const findEvaluationsForPresentationResults = (presentationId: string) =>
    EvaluationModel.find({ presentationId, discarded: { $ne: true } })
          .select("projectId formId evaluatorId external invite status finalPercentage generalFeedback submittedAt")
          .lean()
          .exec();

export const findFormsForPresentationResults = (formIds: string[]) =>
    FormModel.find({ _id: { $in: formIds } }).select("title").lean().exec();

export const findUsersForPresentationResults = (evaluatorIds: string[]) =>
    UserModel.find({ _id: { $in: evaluatorIds } }).select("name avatar").lean().exec();

/** Congela a nota final de cada projeto da apresentação (`totalGrade`). */
export const setPresentationProjectGrades = (grades: { projectId: string; grade: number | null }[]) =>
  PresentationProjectModel.bulkWrite(
    grades.map(({ projectId, grade }) => ({
      updateOne: { filter: { _id: new Types.ObjectId(projectId) }, update: { $set: { totalGrade: grade } } },
    })),
  );
