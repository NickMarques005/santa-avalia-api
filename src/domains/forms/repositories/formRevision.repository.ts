// Consultas usadas por formRevision.service (extraídas do service: só acesso a dados, sem regra).
import { FormModel } from "../models/form.model";
import type { Types, FlattenMaps } from "mongoose";
import type { IFormSection, IFormScoringConfig, IFormSettings } from "@domains/forms/models/form.model.types";
import type { RevisionFormSide } from "../helpers/formRevisionClassifier.helper";

export const findFormForForm = (formId: string) =>
    FormModel.findById(formId).select("+revisionDraft").lean();

export const updateFormForOpenFormRevision = (formId: string, startedById: Types.ObjectId | null, pauseResponses: boolean, draftSections: IFormSection[], scoring: FlattenMaps<IFormScoringConfig> | undefined, settings: FlattenMaps<IFormSettings> | undefined) =>
    FormModel.findOneAndUpdate(
            { _id: formId, status: "published", revisionState: null },
            {
                $set: {
                    revisionState: { startedAt: new Date(), startedById, pauseResponses },
                    revisionDraft: { sections: draftSections, scoring: scoring ?? undefined, settings: settings ?? undefined },
                },
            },
            { new: true },
        ).lean();

export const updateFormForUpdateFormRevisionDraft = (formId: string, set: Record<string, unknown>) =>
    FormModel.findOneAndUpdate({ _id: formId, revisionState: { $ne: null } }, { $set: set }, { new: true })
            .select("+revisionDraft")
            .lean();

export const updateFormForPublishFormRevision = (formId: string, draftSideValue: RevisionFormSide, scoring: FlattenMaps<IFormScoringConfig> | undefined, settings: FlattenMaps<IFormSettings> | undefined, updatedBy: Types.ObjectId | null) =>
    FormModel.findOneAndUpdate(
            { _id: formId, revisionState: { $ne: null } },
            {
                $set: {
                    sections: draftSideValue.sections,
                    scoring: scoring,
                    settings: settings,
                    revisionState: null,
                    revisionDraft: null,
                    updatedBy,
                },
                $inc: { revision: 1 },
            },
            { new: true },
        ).lean();
