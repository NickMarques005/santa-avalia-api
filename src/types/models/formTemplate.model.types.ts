import { AuditableDocument } from "./audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { IFormSection, IFormSettings, IFormTheme } from "./form.model.types";
import { TemplateType } from "@app-types/features/template/template.types";
import { IGeneralTemplateFields } from "./template.model.types";

export interface IFormTemplate extends IGeneralTemplateFields {
  title: string;
  description?: string;
  sections: IFormSection[];
  theme?: IFormTheme;
  settings?: IFormSettings;
  templateType: TemplateType; // fixo "form" neste model
  formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null } | null;
}

export type FormTemplateDocument = AuditableDocument<WithLifecycle<IFormTemplate>>;
