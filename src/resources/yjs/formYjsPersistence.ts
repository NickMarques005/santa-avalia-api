import { IFormSection } from "@app-types/models/form.model.types";
import { FormRepository } from "@domains/forms/repositories/form.repository";
import { FormModel } from "@domains/forms/models/form.model";
import { syncSectionImages } from "@domains/forms/helpers/syncSectionImages.helper";
import { isFormStructureLocked } from "@domains/forms/helpers/formStructureLock.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { applyResolvedSectionImages, readSectionsFromYMap } from "./formYjsSchema";
import type { WSSharedDoc } from "./formYjsDoc";
import { recordFormEdit } from "@domains/admin/services/usageRecorder.service";

/**
 * Debounce de 2s. Escreve direto via
 * `FormRepository.updateById` — sem passar por `UpdateFormDto`/
 * `updateFormService` (caminho de escrita próprio do servidor Yjs,
 * nunca exposto como rota HTTP pública).
 */
const PERSIST_DEBOUNCE_MS = 2000;

// Mantém um timer por formId ativo, pra debounce de persistência.
const pendingTimers = new Map<string, NodeJS.Timeout>();

/**
 * Encadeia execuções de `persistFormDoc` por `formId` — `persistFormDoc` faz
 * um round-trip assíncrono (`syncSectionImages`, potencialmente Cloudinary)
 * antes de gravar no Mongo, e sem serialização dois ciclos do mesmo form
 * podem rodar concorrentemente (ex.: usuário sobe uma imagem — ciclo pesado,
 * resolve devagar — e edita o título logo em seguida — novo ciclo, mais
 * leve). Se o ciclo mais ANTIGO (que leu o Y.Doc antes) terminar DEPOIS do
 * mais novo, seu `FormRepository.updateById` sobrescreve o Mongo com um
 * snapshot mais velho, revertendo silenciosamente a edição mais recente (e
 * qualquer seção adicionada nesse intervalo). Encadear por Promise garante
 * que cada execução só começa depois da anterior terminar, então cada
 * `readSectionsFromYMap` é sempre pelo menos tão fresco quanto o ciclo
 * anterior — nunca mais um "last write wins" com o read mais velho vencendo.
 */
const persistChains = new Map<string, Promise<void>>();

function enqueuePersist(doc: WSSharedDoc): Promise<void> {
  const previous = persistChains.get(doc.formId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(() => persistFormDoc(doc));
  persistChains.set(doc.formId, next);
  next
    .catch(() => {})
    .finally(() => {
      if (persistChains.get(doc.formId) === next) {
        persistChains.delete(doc.formId);
      }
    });
  return next;
}

// Agendado pelo debounce (ou chamado diretamente no último disconnect) — persiste o estado atual do doc no Mongo.
export function scheduleFormPersistence(doc: WSSharedDoc): void {
  const existing = pendingTimers.get(doc.formId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    pendingTimers.delete(doc.formId);
    enqueuePersist(doc).catch((err) => {
      console.error(`(Yjs) Falha ao persistir form ${doc.formId}:`, err);
    });
  }, PERSIST_DEBOUNCE_MS);

  pendingTimers.set(doc.formId, timer);
}

/** Usado no último disconnect de um doc — grava imediatamente, sem esperar o debounce. */
export async function flushFormPersistence(doc: WSSharedDoc): Promise<void> {
  const existing = pendingTimers.get(doc.formId);
  if (existing) {
    clearTimeout(existing);
    pendingTimers.delete(doc.formId);
  }
  await enqueuePersist(doc);
}

/**
 * `weight` (ISectionWeight, e `weight`/`rubric`/`gridWeights` por questão)
 * SÃO campos normais do Y.Doc — decisão fechada em `progress/RDN - Form
 * Builder Completo.md` §7, ver comentário em `formYjsSchema.ts`. `sections
 * FromDoc` já vem com o `weight` que o(s) cliente(s) configuraram; grava-se
 * como está, sem reaplicar um valor antigo do Mongo por cima (fazer isso
 * descartava toda configuração de scoring feita no builder a cada ciclo de
 * debounce).
 *
 * Imagens (`content.image`/`inlineImage`/`option.imageUrl`) passam por
 * `syncSectionImages` antes de gravar — mesmo helper usado pelo PATCH REST
 * (`updateFormService`), move de temp/limpa antiga contra o estado atual do
 * Mongo. Só o Mongo sozinho não basta aqui: o Y.Doc em memória (fonte de
 * verdade da sessão colaborativa) precisa ser corrigido de volta também,
 * senão o próximo ciclo de debounce (2s) leria de novo o `imageId` de temp/
 * já movido do Y.Doc e tentaria mover um asset que não existe mais — ver
 * `applyResolvedSectionImages` (`formYjsSchema.ts`).
 */
async function persistFormDoc(doc: WSSharedDoc): Promise<void> {
  const sectionsFromDoc = readSectionsFromYMap(doc);

  // Revisão aberta (form publicado): o builder edita o RASCUNHO — grava em `revisionDraft.sections`, com as imagens
  // contadas contra o próprio rascunho (que tem referências próprias desde a abertura), nunca contra o publicado.
  const withDraft = await FormModel.findById(doc.formId).select("+revisionDraft revisionState").lean();
  if (withDraft?.revisionState && withDraft.revisionDraft) {
    const resolvedDraft = (await syncSectionImages(
      sectionsFromDoc as unknown as Record<string, unknown>[],
      withDraft.revisionDraft.sections as IFormSection[] | undefined,
    )) as unknown as IFormSection[];
    await FormModel.updateOne(
      { _id: doc.formId, revisionState: { $ne: null } },
      { $set: { "revisionDraft.sections": resolvedDraft } },
    );
    applyResolvedSectionImages(doc, sectionsFromDoc, resolvedDraft);
    recordFormEdit(doc.formId);
    return;
  }

  const current = await FormRepository.findByIdLean(doc.formId); // persistência Yjs só é pra forms do tipo "event", que sempre têm `_id` no Mongo
  if (!current) {
    console.warn(`(Yjs) Persistência abortada: form ${doc.formId} não encontrado no Mongo.`);
    return;
  }

  // Trava autoritativa (lê o status atual do Mongo): form publicado/arquivado nunca tem a estrutura
  // regravada, mesmo que um cliente desatualizado tenha conseguido editar o doc em memória.
  if (isFormStructureLocked(current.status)) {
    console.warn(`(Yjs) Persistência ignorada: form ${doc.formId} está ${current.status} (estrutura congelada).`);
    return;
  }

  const resolved = (await syncSectionImages(
    sectionsFromDoc as unknown as Record<string, unknown>[],
    current.sections as IFormSection[] | undefined,
  )) as unknown as IFormSection[];

  await FormRepository.updateById(doc.formId, { sections: resolved });
  recordFormEdit(doc.formId);

  // Se houver usuários ainda conectados (mesmo que não estejam editando nada), garante que eles constem como editores do form no Mongo.
  if (doc.editingUids.size > 0) {
    const editorOids = (await Promise.all([...doc.editingUids].map(resolveUserObjectId))).filter(
      (oid): oid is NonNullable<typeof oid> => oid !== null,
    );
    await FormRepository.addEditors(doc.formId, editorOids);
  }

  console.log(`(Yjs) Persistido form ${doc.formId}: ${resolved.length} seções gravadas.`);

  // sectionsFromDoc (sem weight) é o baseline correto pra comparar contra
  // `resolved` — weight nunca existe no Y.Doc, então incluí-lo faria todo
  // content parecer "mudado" incorretamente pro diff campo a campo.
  applyResolvedSectionImages(doc, sectionsFromDoc, resolved);
}
