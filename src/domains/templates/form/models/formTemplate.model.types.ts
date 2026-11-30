import { AuditableDocument } from "../../../../types/mongoose/auditableDocument.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { IFormHeader, IFormSection, IFormSettings, IFormTheme } from "../../../forms/models/form.model.types";
import { TemplateType } from "@app-types/features/template/template.types";
import { IGeneralTemplateFields } from "../../discipline/models/templateDiscipline.model.types";

export interface IFormTemplate extends IGeneralTemplateFields {
  title: string;
  description?: string;
  sections: IFormSection[];
  theme?: IFormTheme;
  settings?: IFormSettings;
  templateType: TemplateType; // fixo "form" neste model
  formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
  header?: IFormHeader | null;
}

export type FormTemplateDocument = AuditableDocument<WithLifecycle<IFormTemplate>>;
