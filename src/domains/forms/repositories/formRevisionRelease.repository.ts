// Consultas usadas por formRevisionRelease.service (extraídas do service: só acesso a dados, sem regra).
import { FormModel } from "../models/form.model";

export const updateFormForReleaseFormRevision = (formId: string) =>
    FormModel.findOneAndUpdate(
            { _id: formId, revisionState: { $ne: null } },
            { $set: { revisionState: null, revisionDraft: null } },
        )
            .select("+revisionDraft")
            .lean();

export const findFormForReleaseFormRevision = (formId: string) =>
    FormModel.findById(formId).select("revisionState").lean();
