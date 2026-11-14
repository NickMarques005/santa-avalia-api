import { FormModel } from "../models/form.model";
import { syncSectionImages } from "../helpers/syncSectionImages.helper";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { freezeAndFlushFormDoc, rehydrateFormDoc, setFormDocReadOnly } from "@resources/yjs/formYjsDoc";
import type { IFormSection } from "@app-types/models/form.model.types";

/**
 * Fecha uma revisão SEM publicá-la (descartar, ou o evento encerrou com ela aberta). Módulo à parte para o
 * encerramento do evento (form.services) usá-lo sem import circular com o serviço de revisão.
 *
 * Ordem: congela + grava o Y.Doc (nenhuma persistência em voo pode recriar o rascunho depois) → reivindica a revisão
 * atomicamente (só um chamador limpa) → solta as referências de imagem/vídeo do rascunho → libera a pausa → devolve o
 * doc em memória à versão publicada (os clientes recebem como update remoto).
 */
export const releaseFormRevision = async (formId: string): Promise<{ released: boolean; unlockedIds: string[] }> => {
    await freezeAndFlushFormDoc(formId);

    const claimed = await FormModel.findOneAndUpdate(
        { _id: formId, revisionState: { $ne: null } },
        { $set: { revisionState: null, revisionDraft: null } },
    )
        .select("+revisionDraft")
        .lean();

    if (!claimed) {
        // Outro chamador já fechou (ou não havia revisão): só devolve o doc ao estado de edição de antes.
        const current = await FormModel.findById(formId).select("revisionState").lean();
        setFormDocReadOnly(formId, !current?.revisionState);
        return { released: false, unlockedIds: [] };
    }

    // O rascunho tem referências próprias desde a abertura (`referenceSectionImages`): soltar todas não afeta o publicado.
    await syncSectionImages([], (claimed.revisionDraft?.sections as IFormSection[] | undefined) ?? []);
    const unlockedIds = await EvaluationsRepository.unlockFormRevisionLocks(formId);
    rehydrateFormDoc(formId, (claimed.sections as IFormSection[]) ?? [], true);
    return { released: true, unlockedIds };
};
