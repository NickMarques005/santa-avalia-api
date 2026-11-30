import { Model, Schema, model } from "mongoose";
import { FormTemplateDocument } from "@domains/templates/form/models/formTemplate.model.types";
import { formSectionSchema, formThemeSchema, formSettingsSchema, formSnapshotSchema, formHeaderSchema } from "@domains/forms/models/form.model";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { lifecyclePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";
import { generalTemplatePlugin } from "@domains/templates/shared/generalTemplate.plugin";

const formTemplateSchema = new Schema<FormTemplateDocument>(
  {
    title: { type: String, required: true },
    description: { type: String, default: "" },
    sections: { type: [formSectionSchema], default: [] },
    theme: formThemeSchema,
    settings: formSettingsSchema,
    templateType: {
      type: String,
      enum: ["discipline", "form", "report"],
      required: true,
      default: "form",
    },
    // { url, imageId, contentHash } — mesmo padrão de Form.formSnapshot (ver
    // form.model.ts). Template nunca gera captura própria, só REFERENCIA a
    // do form de origem (promoteFormToTemplateService/duplicateFormTemplateService),
    // por isso guarda `imageId` — necessário pra reference_count (AssetService).
    // `formSnapshotUrl` continua existindo pro client, mas como campo
    // derivado na leitura (ver withFormSnapshotUrl em form-template.service.ts),
    // nunca mais gravável direto via update.
    formSnapshot: { type: formSnapshotSchema, default: null },
    // Só banner + imagem de referência (título/descrição ficam na raiz). Cada imagem conta uma
    // referência no AssetService enquanto o template existir.
    header: { type: formHeaderSchema, default: null },
  },
  { timestamps: true },
);

formTemplateSchema.plugin(generalTemplatePlugin);
formTemplateSchema.plugin(lifecyclePlugin);
formTemplateSchema.plugin(auditPlugin);

export const FormTemplateModel: Model<FormTemplateDocument> = model<FormTemplateDocument>(
  "Form_Template",
  formTemplateSchema,
);
