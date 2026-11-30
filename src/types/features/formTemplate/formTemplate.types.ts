import { GeneralTemplate } from "@app-types/features/template/template.types";
import { FormSection, FormSettings, FormTheme } from "../form/form.types";
import { IFormHeader } from "@domains/forms/models/form.model.types";

export type FormTemplate = GeneralTemplate & {
  templateType: "form";
  title: string;
  description?: string;
  sections: FormSection[];
  theme?: FormTheme;
  settings?: FormSettings;
  formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
  /** Computado na leitura a partir de `formSnapshot.url` (ver withFormSnapshotUrl em form-template.service.ts) — nunca persistido. */
  formSnapshotUrl?: string | null;
  /** Só banner + imagem de referência. */
  header?: IFormHeader | null;
};

export interface CompactFormTemplate {
  id: string;
  title: string;
  description?: string;
  visibility: FormTemplate["visibility"];
  tags?: string[];
  usageCount: number;
}
