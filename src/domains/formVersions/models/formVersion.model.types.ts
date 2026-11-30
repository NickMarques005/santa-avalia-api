import { Types } from "mongoose";
import { AuditableDocument } from "../../../types/mongoose/auditableDocument.types";
import { IFormHeader, IFormScoringConfig, IFormSection, IFormSettings, IFormTheme } from "../../forms/models/form.model.types";

/**
 * Trigger de captura — distingue de que fluxo veio o checkpoint, sem afetar
 * como ele é restaurado (mesmo shape independente do trigger).
 */
export type FormVersionTrigger = "publish" | "periodic" | "manual" | "leave";

export interface IFormVersion {
    formId: Types.ObjectId;
    title: string;
    sections: IFormSection[];
    header?: IFormHeader;
    theme?: IFormTheme;
    settings?: IFormSettings;
    scoring?: IFormScoringConfig;
    /** Screenshot 1:1 desta versão — nasce junto (reaproveitando o asset atual via reference_count quando o conteúdo visual não mudou, ou um novo upload quando mudou), nunca é substituído depois de criado. */
    formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
    trigger: FormVersionTrigger;
}

/** Sem lifecycle plugin — versões são podadas por hard-delete (cap por form), nunca soft-delete. */
export type FormVersionDocument = AuditableDocument<IFormVersion>;
