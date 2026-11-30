// Consultas usadas por evaluationFormVideo.service (extraídas do service: só acesso a dados, sem regra).
import { FormModel } from "@domains/forms/models/form.model";
import type { Types } from "mongoose";

export const findFormForEvaluationFormVideoUrl = (formId: Types.ObjectId) =>
    FormModel.findById(formId).select("sections").lean();
