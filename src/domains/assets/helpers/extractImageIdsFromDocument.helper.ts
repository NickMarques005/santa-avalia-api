import { IFormSection } from "@domains/forms/models/form.model.types";
import { TEMP_FOLDER, UploadContext, VideoContext } from "@app-types/storage/storagePaths.types";

export interface ExtractedImageRef {
    imageId: string;
    context: UploadContext | VideoContext;
}

interface ExtractableDocument {
    sections?: IFormSection[] | null;
    header?: {
        bannerImageId?: string | null;
        imageReferenceImageId?: string | null;
    } | null;
    formSnapshot?: { imageId?: string | null } | null;
}

const TEMP_PREFIX = `${TEMP_FOLDER}/`;

const pushIfPermanent = (
    refs: ExtractedImageRef[],
    imageId: string | null | undefined,
    context: UploadContext | VideoContext,
) => {
    // Ids ainda em temp/ nunca são "referência" pra fins de contagem — são
    // geridos só pelo job cleanupOrphanTempImages, nunca por este sistema.
    if (!imageId || imageId.startsWith(TEMP_PREFIX)) return;
    refs.push({ imageId, context });
};

/**
 * Enumera toda referência de imagem de um documento "form-shaped" (Form ou
 * FormVersion) — um item por OCORRÊNCIA, não por id distinto: se o mesmo
 * `imageId` aparece em 2 campos diferentes do mesmo documento (ex.:
 * duplicateContent no frontend pode deixar 2 blocos apontando pro mesmo
 * asset), a lista traz o id duas vezes, pra que incrementar/decrementar
 * reflita exatamente quantas vezes o documento referencia aquele asset.
 *
 * Usado pelos pontos que precisam do documento INTEIRO (criar/podar/excluir
 * versão, hard-delete de form) — o caminho granular de
 * `syncSectionImages.helper.ts` (autosave campo a campo) não usa isto, tem
 * seu próprio walk casado por chave de seção/conteúdo/opção.
 */
export const extractImageIdsFromDocument = (doc: ExtractableDocument): ExtractedImageRef[] => {
    const refs: ExtractedImageRef[] = [];

    for (const section of doc.sections ?? []) {
        for (const content of section.content ?? []) {
            if (content.type === "image") {
                pushIfPermanent(refs, content.image?.imageId, "form-inline");
            }
            if (content.type === "video") {
                // O `videoId` é a key do objeto no R2; entra na mesma contagem de referências das imagens.
                pushIfPermanent(refs, content.video?.videoId, "form-video");
            }
            if (content.type === "question") {
                pushIfPermanent(refs, content.inlineImage?.imageId, "form-inline");
                for (const option of content.options ?? []) {
                    pushIfPermanent(refs, option.imageId, "form-inline");
                }
            }
        }
    }

    pushIfPermanent(refs, doc.header?.bannerImageId, "form-banner");
    pushIfPermanent(refs, doc.header?.imageReferenceImageId, "form-reference");
    pushIfPermanent(refs, doc.formSnapshot?.imageId, "form-screenshot");

    return refs;
};
