import { objectStorageService, isStorageNotFoundError } from "@resources/storage/services/objectStorage.service";
import { videoStorageService } from "@resources/storage/services/videoStorage.service";
import { TEMP_FOLDER, UploadContext, VIDEO_FOLDER_MAP, VIDEO_TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { IChoiceOptionItem, IFormContent, IFormHeader, IFormSection, IInlineImageData, IVideoData } from "@domains/forms/models/form.model.types";
import { incrementAssetReference, decrementAssetReference } from "@domains/assets/services/asset.service";

/**
 * Move de temp pra permanente (se aplicável) + ajusta a contagem de
 * referências do asset (AssetService) — comparando `imageId` antigo x novo
 * sempre que diferirem, não só quando o novo vier de temp/. Necessário
 * porque `header`/`sections` são mandados/persistidos inteiros a cada
 * autosave (REST) ou ciclo de persistência (Yjs), sem rota dedicada de
 * remoção — só ajustar a contagem no caso "novo vem de temp" deixaria o
 * asset antigo com contagem presa quando o campo é limpo (`undefined`) sem
 * uma nova imagem no lugar.
 *
 * Nunca chama o Cloudinary pra apagar diretamente: decrementar a zero só
 * marca o asset `pending_deletion` (ver AssetService) — a exclusão real do
 * Cloudinary é assíncrona, feita pelo job cleanupPendingDeletionAssets após
 * a janela de graça, e só se ninguém tiver re-referenciado o asset nesse
 * meio-tempo (outra versão, um "Criar novo" a partir de uma versão etc.).
 *
 * Defesa contra reenvio de `imageId` de temp/ já movido: quem chama este
 * helper nunca aplica de volta o `imageId` resolvido de um ciclo anterior
 * na fonte de verdade que releu (form do frontend no REST; Y.Doc em memória
 * no Yjs — este último corrige isso separadamente via
 * `applyResolvedSectionImages`, mas só depois deste ciclo já ter rodado),
 * então o mesmo `imageId` de temp/ pode chegar de novo — nesse ponto o
 * asset original em temp/ já não existe mais (foi renomeado). Se o move
 * falhar com 404 e já existe um `imageId` permanente salvo, trata como
 * idempotente (mantém o estado atual) em vez de quebrar o ciclo.
 */
export const resolveImageField = async (
  oldUrl: string | undefined,
  oldImageId: string | null | undefined,
  newUrl: string | undefined,
  newImageId: string | null | undefined,
  context: UploadContext,
  fieldLabel: string,
): Promise<{ url: string | undefined; imageId: string | null }> => {
  let url = newUrl;
  let imageId = newImageId ?? null;

  if (imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    try {
      const moved = await objectStorageService.moveImageFromTemp(imageId, context);
      url = moved.newUrl;
      imageId = moved.newPublicId;
    } catch (err) {
      if (oldImageId && !oldImageId.startsWith(`${TEMP_FOLDER}/`) && isStorageNotFoundError(err)) {
        console.warn(
          `(syncSectionImages) ${fieldLabel}: imageId de temp/ não encontrado (provável reenvio de upload já movido) — mantendo imagem atual.`,
        );
        return { url: oldUrl, imageId: oldImageId };
      }
      throw err;
    }
  }

  if (oldImageId !== imageId) {
    if (oldImageId) await decrementAssetReference(oldImageId);
    if (imageId) await incrementAssetReference(imageId, context);
  }

  return { url, imageId };
};

type FormSnapshotField = { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;

/**
 * Variante de `resolveImageField` específica pro `formSnapshot` (thumbnail
 * do form) — com um atalho extra: o `formSnapshot` é uma RENDERIZAÇÃO
 * derivada do form (recorte fixo 440x280 do topo, ver
 * `captureFormSnapshot.helper.ts` no front), não conteúdo editado
 * diretamente — então duas capturas podem ser pixel-idênticas mesmo com
 * `sections` diferentes por baixo (mudança fora do recorte visível). O
 * client já detecta isso via hash e evita re-upload na maioria dos casos;
 * este atalho é o enforcement do servidor (fonte da verdade) pro mesmo caso
 * — protege contra um client desatualizado/bugado (ex: outra aba já
 * confirmou um `formSnapshot` diferente nesse meio-tempo) mandar um upload
 * novo que, por coincidência ou nem tanto, renderiza pro mesmo pixel content
 * de novo. Quando o hash bate com o `current`, o upload novo (se houver, em
 * temp/) é descartado direto do Cloudinary — nunca foi referenciado, então
 * não passa pelo fluxo de `reference_count`/`pending_deletion`.
 *
 * `mode` distingue os dois callers, que têm semânticas de posse diferentes:
 * - `"replace"` (`updateFormService`, `Form.formSnapshot`): campo mutável,
 *   `current` é de fato substituído — delega pra `resolveImageField`
 *   (decrementa `current` x incrementa o novo).
 * - `"additive"` (`createFormVersionService`, `FormVersion.formSnapshot`):
 *   cada versão é uma referência independente e imutável — `current` (o
 *   snapshot da versão anterior) continua pertencendo àquele documento, NÃO
 *   pode ser decrementado aqui. Só resolve o upload novo (move de temp/ se
 *   aplicável); quem chama incrementa a referência da nova versão depois,
 *   de uma vez, junto com o resto do conteúdo (`AssetService.incrementRefs`).
 */
export const resolveFormSnapshotField = async (
  current: FormSnapshotField,
  incoming: FormSnapshotField,
  mode: "replace" | "additive" = "replace",
): Promise<FormSnapshotField> => {
  if (
    incoming?.contentHash &&
    current?.contentHash &&
    incoming.contentHash === current.contentHash
  ) {
    if (incoming.imageId && incoming.imageId !== current.imageId && incoming.imageId.startsWith(`${TEMP_FOLDER}/`)) {
      await objectStorageService.deleteImage(incoming.imageId).catch((err) => {
        console.warn(`(syncSectionImages) formSnapshot: falha ao descartar upload redundante ${incoming.imageId}:`, err);
      });
    }
    // Mesma imagem, mas o front confirmou que ela também vale pro conteúdo atual: guarda o sourceHash novo.
    return { ...current, sourceHash: incoming.sourceHash ?? current.sourceHash ?? null };
  }

  if (mode === "additive") {
    if (!incoming) return null;
    if (incoming.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
      const moved = await objectStorageService.moveImageFromTemp(incoming.imageId, "form-screenshot");
      return { url: moved.newUrl, imageId: moved.newPublicId, contentHash: incoming.contentHash ?? null, sourceHash: incoming.sourceHash ?? null };
    }
    return incoming;
  }

  const resolved = await resolveImageField(
    current?.url,
    current?.imageId,
    incoming?.url,
    incoming?.imageId,
    "form-screenshot",
    "screenshot do form",
  );

  if (!resolved.imageId) return null;
  return {
    url: resolved.url as string,
    imageId: resolved.imageId,
    contentHash: incoming?.contentHash ?? null,
    sourceHash: incoming?.sourceHash ?? null,
  };
};

/**
 * Vídeo do bloco `video`: mesmo contrato de `resolveImageField` (move de temp/ para a pasta definitiva e acerta o
 * `reference_count`), mas sem URL — o `videoId` é a própria key. A key definitiva é a de temp/ com a pasta trocada,
 * então o move é idempotente: se a origem já não existe (PATCH reenviado após falha, ou dois saves em paralelo) e o
 * destino existe, adota o destino em vez de falhar.
 */
export const resolveVideoId = async (
  oldVideoId: string | null | undefined,
  newVideoId: string | null | undefined,
  fieldLabel: string,
): Promise<string | null> => {
  let videoId = newVideoId ?? null;

  if (videoId?.startsWith(`${VIDEO_TEMP_FOLDER}/`)) {
    try {
      videoId = await videoStorageService.moveFromTemp(videoId, "form-video");
    } catch (err) {
      if (!isStorageNotFoundError(err)) throw err;
      const finalKey = `${VIDEO_FOLDER_MAP["form-video"]}/${videoId.slice(VIDEO_TEMP_FOLDER.length + 1)}`;
      if (await videoStorageService.head(finalKey)) {
        console.warn(`(syncSectionImages) ${fieldLabel}: videoId de temp/ já movido — adotando o vídeo definitivo.`);
        videoId = finalKey;
      } else if (oldVideoId && !oldVideoId.startsWith(`${VIDEO_TEMP_FOLDER}/`)) {
        console.warn(`(syncSectionImages) ${fieldLabel}: videoId de temp/ não encontrado — mantendo vídeo atual.`);
        return oldVideoId;
      } else {
        throw err;
      }
    }
  }

  if (oldVideoId !== videoId) {
    if (oldVideoId) await decrementAssetReference(oldVideoId);
    if (videoId) await incrementAssetReference(videoId, "form-video");
  }

  return videoId;
};

type SectionImageRef = { url?: string; imageId?: string | null };

/** Chave estável por imagem dentro da árvore de `sections`, casada por id de seção/conteúdo/opção. */
const sectionImageKey = (sectionId: string, contentId: string, suffix: string) =>
  `${sectionId}::${contentId}::${suffix}`;

const collectSectionImages = (sections: IFormSection[] | undefined): Map<string, SectionImageRef> => {
  const map = new Map<string, SectionImageRef>();
  for (const section of sections ?? []) {
    for (const content of section.content ?? []) {
      if (content.type === "image" && content.image) {
        map.set(sectionImageKey(section.id, content.id, "image"), {
          url: content.image.url,
          imageId: content.image.imageId,
        });
      }
      if (content.type === "video" && content.video?.videoId) {
        map.set(sectionImageKey(section.id, content.id, "video"), { imageId: content.video.videoId });
      }
      if (content.type === "question") {
        if (content.inlineImage) {
          map.set(sectionImageKey(section.id, content.id, "inlineImage"), {
            url: content.inlineImage.url,
            imageId: content.inlineImage.imageId,
          });
        }
        for (const option of content.options ?? []) {
          if (option.imageUrl || option.imageId) {
            map.set(sectionImageKey(section.id, content.id, `option::${option.id}`), {
              url: option.imageUrl,
              imageId: option.imageId,
            });
          }
        }
      }
    }
  }
  return map;
};

/** Formato solto de `content`/`options` como chegam no PATCH REST (`FormSectionDto` é `z.record`) ou lidos do Y.Doc — sem shape forte. */
type RawSectionContent = Record<string, unknown> & {
  id: string;
  type?: string;
  image?: Partial<IInlineImageData>;
  inlineImage?: Partial<IInlineImageData>;
  video?: Partial<IVideoData>;
  options?: Array<Record<string, unknown> & Partial<IChoiceOptionItem> & { id: string }>;
};
type RawSection = Record<string, unknown> & { id: string; content?: RawSectionContent[] };

/**
 * Percorre uma árvore de `sections` (vinda do PATCH REST ou lida do Y.Doc)
 * resolvendo cada campo de imagem (`content.image`, `content.inlineImage`,
 * `option.imageUrl`) contra o estado atual do banco — move de temp/ajusta
 * a contagem via `resolveImageField`, casado por id em vez de campo único.
 * Imagens de itens removidos (seção/pergunta/opção deletados, ou campo de
 * imagem limpo) têm sua referência decrementada ao final, comparando as
 * chaves visitadas contra as antigas.
 *
 * Usado por dois callers: `updateFormService` (REST, forms `type:"single"`)
 * e `persistFormDoc` (Yjs, forms `type:"event"` — ver `formYjsPersistence.ts`
 * e `applyResolvedSectionImages` em `formYjsSchema.ts`, que corrige de volta
 * o Y.Doc em memória depois deste helper resolver o que vai pro Mongo).
 */
export const syncSectionImages = async (
  newSections: Record<string, unknown>[],
  currentSections: IFormSection[] | undefined,
): Promise<Record<string, unknown>[]> => {
  const oldImages = collectSectionImages(currentSections);
  const visitedKeys = new Set<string>();

  const resolveField = async (key: string, url: string | undefined, imageId: string | null | undefined, fieldLabel: string) => {
    visitedKeys.add(key);
    const old = oldImages.get(key);
    return resolveImageField(old?.url, old?.imageId, url, imageId, "form-inline", fieldLabel);
  };

  const result = await Promise.all(
    (newSections as RawSection[]).map(async (section) => {
      const content = await Promise.all(
        (section.content ?? []).map(async (rawContent) => {
          const contentOut: RawSectionContent = { ...rawContent };

          if (contentOut.type === "image" && contentOut.image) {
            const key = sectionImageKey(section.id, contentOut.id, "image");
            const resolved = await resolveField(key, contentOut.image.url, contentOut.image.imageId, "imagem de seção");
            contentOut.image = { ...contentOut.image, url: resolved.url, imageId: resolved.imageId } as IInlineImageData;
          }

          if (contentOut.type === "video" && contentOut.video?.videoId) {
            const key = sectionImageKey(section.id, contentOut.id, "video");
            visitedKeys.add(key);
            const videoId = await resolveVideoId(oldImages.get(key)?.imageId, contentOut.video.videoId, "vídeo de seção");
            contentOut.video = { ...contentOut.video, videoId: videoId ?? undefined } as IVideoData;
          }

          if (contentOut.type === "question") {
            if (contentOut.inlineImage) {
              const key = sectionImageKey(section.id, contentOut.id, "inlineImage");
              const resolved = await resolveField(key, contentOut.inlineImage.url, contentOut.inlineImage.imageId, "imagem inline da pergunta");
              contentOut.inlineImage = {
                ...contentOut.inlineImage,
                url: resolved.url,
                imageId: resolved.imageId,
              } as IInlineImageData;
            }

            if (Array.isArray(contentOut.options)) {
              contentOut.options = await Promise.all(
                contentOut.options.map(async (option) => {
                  if (!option.imageUrl && !option.imageId) return option;
                  const key = sectionImageKey(section.id, contentOut.id, `option::${option.id}`);
                  const resolved = await resolveField(key, option.imageUrl, option.imageId, "imagem de opção");
                  return { ...option, imageUrl: resolved.url, imageId: resolved.imageId };
                }),
              );
            }
          }

          return contentOut;
        }),
      );

      return { ...section, content };
    }),
  );

  await Promise.all(
    [...oldImages.entries()]
      .filter(([key, ref]) => !visitedKeys.has(key) && ref.imageId)
      .map(([, ref]) => decrementAssetReference(ref.imageId as string)),
  );

  return result;
};

/**
 * Referencia (não clona mais) um único asset fora da árvore de `sections` —
 * banner/imagem de referência do header, formSnapshot. Usado por
 * `duplicateFormService`: a cópia aponta pro MESMO `public_id` do original,
 * com `reference_count` incrementado (ver AssetService) — excluir a imagem
 * de um lado só decrementa a contagem, nunca chama o Cloudinary enquanto o
 * outro lado ainda referenciar (ver `decrementAssetReference`).
 */
export const referenceSingleImage = async (
  ref: { url?: string; imageId?: string | null } | null | undefined,
  context: UploadContext,
): Promise<{ url: string; imageId: string } | null> => {
  if (!ref?.url || !ref.imageId) return null;
  await incrementAssetReference(ref.imageId, context);
  return { url: ref.url, imageId: ref.imageId };
};

/** Referencia o banner e a imagem de referência de um header; o resto do header passa intacto. */
export const referenceHeaderImages = async <T extends IFormHeader>(header: T): Promise<T> => {
  const [banner, reference] = await Promise.all([
    referenceSingleImage({ url: header.bannerUrl, imageId: header.bannerImageId }, "form-banner"),
    referenceSingleImage({ url: header.imageReferenceUrl, imageId: header.imageReferenceImageId }, "form-reference"),
  ]);
  return {
    ...header,
    bannerUrl: banner?.url,
    bannerImageId: banner?.imageId ?? null,
    imageReferenceUrl: reference?.url,
    imageReferenceImageId: reference?.imageId ?? null,
  };
};

/**
 * Referencia (não clona mais) cada imagem dentro de uma árvore de `sections`
 * — usado por `duplicateFormService`/`promoteFormToTemplateService`/
 * `useFormTemplateService`. A cópia aponta pros MESMOS `imageId`s do
 * original; excluir a imagem (ou a pergunta/opção/seção) de um lado só
 * decrementa `reference_count`, nunca apaga o Cloudinary enquanto o outro
 * lado ainda referenciar.
 */
export const referenceSectionImages = async (
  sections: IFormSection[] | undefined,
): Promise<IFormSection[]> => {
  if (!sections?.length) return [];

  return Promise.all(
    sections.map(async (section) => {
      const content: IFormContent[] = await Promise.all(
        (section.content ?? []).map(async (item): Promise<IFormContent> => {
          if (item.type === "image") {
            if (!item.image?.imageId) return item;
            const referenced = await referenceSingleImage(item.image, "form-inline");
            return { ...item, image: referenced ? { ...item.image, ...referenced } : undefined };
          }

          if (item.type === "video") {
            // O vídeo é compartilhado entre a cópia e o original (mesmo videoId): só sobe a contagem.
            if (item.video?.videoId) await incrementAssetReference(item.video.videoId, "form-video");
            return item;
          }

          if (item.type === "question") {
            let inlineImage = item.inlineImage;
            if (inlineImage?.imageId) {
              const referenced = await referenceSingleImage(inlineImage, "form-inline");
              inlineImage = referenced ? { ...inlineImage, ...referenced } : undefined;
            }

            let options = item.options;
            if (options?.length) {
              options = await Promise.all(
                options.map(async (option) => {
                  if (!option.imageId) return option;
                  const referenced = await referenceSingleImage(
                    { url: option.imageUrl, imageId: option.imageId },
                    "form-inline",
                  );
                  return referenced
                    ? { ...option, imageUrl: referenced.url, imageId: referenced.imageId }
                    : { ...option, imageUrl: undefined, imageId: null };
                }),
              );
            }

            return { ...item, inlineImage, options };
          }

          return item;
        }),
      );

      return { ...section, content };
    }),
  );
};
