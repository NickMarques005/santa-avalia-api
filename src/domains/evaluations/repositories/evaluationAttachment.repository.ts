// Consultas usadas por evaluationAttachment.service (extraídas do service: só acesso a dados, sem regra).
import { FormModel } from "@domains/forms/models/form.model";
import type { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import type { IEvaluationAttachment } from "@domains/evaluations/models/evaluation.model.types";

export const findFormForUploadEvaluationAttachment = (formId: Types.ObjectId) =>
    FormModel.findById(formId).select("sections").lean();

export const updateEvaluationForUploadEvaluationAttachment = (evaluationId: string, attachment: IEvaluationAttachment) =>
    EvaluationModel.updateOne({ _id: evaluationId }, { $push: { attachments: attachment } });

export const updateEvaluationForDeleteEvaluationAttachment = (evaluationId: string, attachmentId: string, questionId: string) =>
    EvaluationModel.updateOne(
            { _id: evaluationId },
            { $pull: { attachments: { id: attachmentId }, "answers.$[a].answer": attachmentId } },
            { arrayFilters: [{ "a.questionId": questionId }] },
        );
