import * as Y from "yjs";
import { IFormContent, IFormSection } from "@app-types/models/form.model.types";

/**
 * Port 1:1 do schema Y.Doc do frontend
 * (`santa-avalia/src/app/stores/form-builder/yjs/formYjsSchema.ts`) — a
 * hierarquia de chaves precisa bater exatamente com o client para as
 * operações CRDT convergirem. `weight`/`rubric`/`gridWeights` (seção e
 * questão) SÃO campos normais do Y.Doc — decisão fechada em
 * `progress/RDN - Form Builder Completo.md` §7 (que supersede a referência
 * antiga à "RDN de Colaboração §2" que os tratava como REST-only): scoring
 * por seção/questão é estrutura colaborativa, só o `FormScoringConfig`
 * global (escala/autoDistribute) continua REST-only. `persistFormDoc`
 * (`formYjsPersistence.ts`) grava o `weight` de seção como veio do Y.Doc,
 * sem mesclar com o Mongo.
 */

export const FORM_YDOC_SECTIONS_KEY = "sections";
const CONTENT_KEY = "content";
const OMITTED_SECTION_KEYS = new Set(["content"]);

/**
 * Origem das transações Yjs geradas por `applyResolvedSectionImages` — usado
 * por `formYjsDoc.ts` (`WSSharedDoc.on("update", ...)`) pra não reagendar
 * mais um ciclo de `persistFormDoc` quando o próprio update foi a correção
 * de imagem pós-persistência, evitando um ciclo de gravação extra a cada
 * imagem resolvida (RDN — Imagens em sections pra forms type:"event", §4).
 */
export const IMAGE_RESOLVE_ORIGIN = "image-resolve";

/** Campos de imagem por item de `content` — únicos tocados por `applyResolvedSectionImages`. */
const IMAGE_CONTENT_FIELDS = ["image", "inlineImage", "options", "video"] as const;

export type SectionYMap = Y.Map<unknown>;
export type ContentYMap = Y.Map<unknown>;

export function createContentYMap(content: IFormContent): ContentYMap {
  const map = new Y.Map<unknown>();
  for (const [key, value] of Object.entries(content)) {
    map.set(key, value ?? null);
  }
  return map;
}

export function contentYMapToContent(map: ContentYMap): IFormContent {
  const obj: Record<string, unknown> = {};
  map.forEach((value, key) => {
    if (value !== null) obj[key] = value;
  });
  return obj as unknown as IFormContent;
}

export function createSectionYMap(section: IFormSection): SectionYMap {
  const map = new Y.Map<unknown>();
  for (const [key, value] of Object.entries(section)) {
    if (OMITTED_SECTION_KEYS.has(key)) continue;
    map.set(key, value ?? null);
  }

  const contentMap = new Y.Map<ContentYMap>();
  for (const content of section.content) {
    contentMap.set(content.id, createContentYMap(content));
  }
  map.set(CONTENT_KEY, contentMap);

  return map;
}

export function sectionYMapToSection(map: SectionYMap): IFormSection {
  const obj: Record<string, unknown> = {};
  map.forEach((value, key) => {
    if (key === CONTENT_KEY || value === null) return;
    obj[key] = value;
  });

  const contentMap = map.get(CONTENT_KEY) as Y.Map<ContentYMap> | undefined;
  const content = contentMap ? Array.from(contentMap.values()).map(contentYMapToContent) : [];
  content.sort((a, b) => a.order - b.order);

  return { ...(obj as unknown as IFormSection), content };
}

export function getSectionsYMap(doc: Y.Doc): Y.Map<SectionYMap> {
  return doc.getMap<SectionYMap>(FORM_YDOC_SECTIONS_KEY);
}

/** Usado só na criação do WSSharedDoc, pra hidratar a partir do Mongo — nunca chamado depois disso. */
export function hydrateSectionsYMap(doc: Y.Doc, sections: IFormSection[]): void {
  const sectionsMap = getSectionsYMap(doc);
  doc.transact(() => {
    Array.from(sectionsMap.keys()).forEach((key) => sectionsMap.delete(key));
    for (const section of sections) {
      sectionsMap.set(section.id, createSectionYMap(section));
    }
  }, "hydrate-from-mongo");
}

export function readSectionsFromYMap(doc: Y.Doc): IFormSection[] {
  const sectionsMap = getSectionsYMap(doc);
  const sections = Array.from(sectionsMap.values()).map(sectionYMapToSection);
  sections.sort((a, b) => a.order - b.order);
  return sections;
}

/**
 * Aplica de volta no Y.Doc os campos de imagem resolvidos por
 * `syncSectionImages` (chamado em `persistFormDoc` antes de gravar no
 * Mongo) — sem isto o Mongo fica com o `imageId` definitivo mas o Y.Doc em
 * memória (fonte de verdade da sessão colaborativa, replicado a todo client
 * conectado) continua com o `imageId` de temp/ já movido, e o próximo ciclo
 * de persistência (2s depois, `PERSIST_DEBOUNCE_MS`) leria de novo esse
 * `imageId` stale do Y.Doc e tentaria mover um asset que já não existe mais
 * em temp/ — repetindo a cada ciclo enquanto a sessão ficar ativa, não só
 * uma vez como no equivalente REST (`resolveImageField` já é defensivo
 * contra isso, mas aqui sem corrigir a fonte o problema nunca pára).
 *
 * `before` é o snapshot de `sections` lido do Y.Doc no INÍCIO do ciclo
 * (antes do round-trip assíncrono com o Cloudinary em `syncSectionImages`),
 * não o Y.Doc ao vivo — usado como baseline pra decidir, campo a campo, se
 * é seguro escrever: se o valor ao vivo no Y.Doc (`contentYMap.get(key)`)
 * ainda bate com `before`, ninguém editou esse campo durante o round-trip e
 * a escrita é segura; se já mudou, um client editou esse mesmo campo
 * enquanto a imagem era resolvida — pula a correção deste campo neste
 * ciclo (o próximo ciclo de persistência resolve a versão mais nova, que já
 * vai ler o `imageId` definitivo do Mongo/current, não mais o de temp/).
 *
 * Só abre uma transação Yjs (`doc.transact`, o que dispara "update" e
 * reenfileira mais um ciclo de persistência — ver `IMAGE_RESOLVE_ORIGIN` em
 * `formYjsDoc.ts`) quando há pelo menos uma escrita real a fazer; retorna
 * `false` sem tocar o doc quando não há nada pra corrigir (caso comum —
 * maioria dos ciclos de persistência não envolve imagem nova/removida).
 */
export function applyResolvedSectionImages(
  doc: Y.Doc,
  before: IFormSection[],
  after: IFormSection[],
): boolean {
  const sectionsMap = getSectionsYMap(doc);
  const ops: Array<{ contentYMap: ContentYMap; key: string; value: unknown }> = [];

  for (const afterSection of after) {
    const beforeSection = before.find((s) => s.id === afterSection.id);
    const sectionYMap = sectionsMap.get(afterSection.id);
    if (!beforeSection || !sectionYMap) continue;

    const contentMap = sectionYMap.get(CONTENT_KEY) as Y.Map<ContentYMap> | undefined;
    if (!contentMap) continue;

    for (const afterContent of afterSection.content) {
      const beforeContent = beforeSection.content.find((c) => c.id === afterContent.id);
      const contentYMap = contentMap.get(afterContent.id);
      if (!beforeContent || !contentYMap) continue;

      for (const key of IMAGE_CONTENT_FIELDS) {
        const beforeValue = (beforeContent as unknown as Record<string, unknown>)[key];
        const afterValue = (afterContent as unknown as Record<string, unknown>)[key];
        if (afterValue === undefined) continue;
        if (JSON.stringify(beforeValue) === JSON.stringify(afterValue)) continue;

        const liveValue = contentYMap.get(key);
        if (JSON.stringify(liveValue) !== JSON.stringify(beforeValue)) continue;

        ops.push({ contentYMap, key, value: afterValue });
      }
    }
  }

  if (ops.length === 0) return false;

  doc.transact(() => {
    for (const op of ops) op.contentYMap.set(op.key, op.value);
  }, IMAGE_RESOLVE_ORIGIN);

  return true;
}
