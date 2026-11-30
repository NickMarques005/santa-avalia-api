import { WithAudit } from "@app-types/audit/audit.types";
import {
  IFormHeader,
  IFormScoringConfig,
  IFormSection,
  IFormSettings,
  IFormTheme,
} from "@domains/forms/models/form.model.types";
import { FormVersionTrigger } from "@domains/formVersions/models/formVersion.model.types";
import { AppUser } from "@app-types/user/user.types";

export interface FormVersionBase {
  id: string;
  formId: string;
  title: string;
  sections: IFormSection[];
  header?: IFormHeader;
  theme?: IFormTheme;
  settings?: IFormSettings;
  scoring?: IFormScoringConfig;
  formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
  trigger: FormVersionTrigger;
}

export type FormVersion = WithAudit<FormVersionBase>;

/**
 * Projeção de lista — `GET /forms/:id/versions` nunca traz o corpo pesado
 * (sections/settings/scoring). `createdBy` vem populado (frontend espera
 * `CompactCollaborator`, não o ObjectId cru — ver `formVersion.service.ts`).
 */
export interface FormVersionListItem {
  id: string;
  formId: string;
  title: string;
  theme?: IFormTheme;
  formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
  trigger: FormVersionTrigger;
  createdAt?: string;
  createdBy?: AppUser | null;
}

/**
 * Resposta de `GET /forms/:id/versions/:versionId` — o frontend
 * (`FormBuilderVersionDetail`) espera o corpo restaurável aninhado em
 * `snapshot`, não espalhado na raiz junto dos metadados.
 */
export interface FormVersionDetail extends FormVersionListItem {
  snapshot: {
    title: string;
    sections: IFormSection[];
    header?: IFormHeader;
    theme?: IFormTheme;
    settings?: IFormSettings;
    scoring?: IFormScoringConfig;
    formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
  };
}
