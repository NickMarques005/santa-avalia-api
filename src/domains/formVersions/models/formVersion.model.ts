import { Model, Schema, model } from "mongoose";
import { FormVersionDocument } from "@domains/formVersions/models/formVersion.model.types";
import { formSectionSchema, formScoringSchema, formSettingsSchema, formThemeSchema, formHeaderSchema, formSnapshotSchema } from "@domains/forms/models/form.model";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";

/**
 * Checkpoints restauráveis de um Form — distinto do log de auditoria
 * (EventActivity), que registra "o que aconteceu" mas não é restaurável.
 * Coleção própria (não subdocumento) pra permitir paginação/poda independentes.
 */
const formVersionSchema = new Schema<FormVersionDocument>(
    {
        formId: { type: Schema.Types.ObjectId, ref: "Form", required: true },
        title: { type: String, required: true },
        sections: { type: [formSectionSchema], default: [] },
        header: formHeaderSchema,
        theme: formThemeSchema,
        settings: formSettingsSchema,
        scoring: formScoringSchema,
        // Screenshot 1:1 desta versão — mesmo schema de `Form.formSnapshot`;
        // nasce junto com a versão (reaproveitando o asset atual via
        // reference_count, ou um upload novo se o visual mudou) e nunca é
        // substituído depois, ver `formVersion.service.ts`.
        formSnapshot: { type: formSnapshotSchema, default: null },
        trigger: { type: String, enum: ["publish", "periodic", "manual", "leave"], required: true },
    },
    { timestamps: { createdAt: true, updatedAt: false } },
);

// Sem lifecycle plugin — poda é sempre hard-delete direto (nunca soft-delete).
formVersionSchema.plugin(auditPlugin);

formVersionSchema.index({ formId: 1, createdAt: -1 });

export const FormVersionModel: Model<FormVersionDocument> = model<FormVersionDocument>(
    "Form_Version",
    formVersionSchema,
);
