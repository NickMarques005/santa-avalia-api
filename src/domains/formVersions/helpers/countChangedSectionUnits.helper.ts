import { IFormSection } from "@app-types/models/form.model.types";

/**
 * Conta quantas "unidades" (seções e questões) mudaram entre duas árvores de
 * seções — usado pelo trigger `"leave"` de `formVersion.service.ts` pra
 * decidir se vale a pena forçar uma nova versão antes do intervalo mínimo de
 * 2h (RDN de throttle de versionamento): 1 seção adicionada/removida = 1
 * unidade, 1 seção com QUALQUER campo próprio alterado (fora `content`) = 1
 * unidade, e cada questão adicionada/removida/alterada dentro de uma seção
 * já existente = +1 unidade cada. Comparação por `JSON.stringify` (não
 * precisa de diff estrutural fino, só decidir "mudou ou não").
 */
export function countChangedSectionUnits(
  oldSections: IFormSection[] | undefined,
  newSections: IFormSection[],
): number {
  const oldById = new Map((oldSections ?? []).map((section) => [section.id, section]));
  const newIds = new Set(newSections.map((section) => section.id));

  let count = 0;

  for (const id of oldById.keys()) {
    if (!newIds.has(id)) count += 1;
  }

  for (const section of newSections) {
    const oldSection = oldById.get(section.id);
    if (!oldSection) {
      count += 1;
      continue;
    }

    const { content: oldContent, ...oldRest } = oldSection as unknown as Record<string, unknown> & {
      content?: unknown[];
    };
    const { content: newContent, ...newRest } = section as unknown as Record<string, unknown> & {
      content?: unknown[];
    };

    if (JSON.stringify(oldRest) !== JSON.stringify(newRest)) {
      count += 1;
    }

    const oldContentById = new Map(
      ((oldContent as { id: string }[] | undefined) ?? []).map((item) => [item.id, item]),
    );
    const newContentList = (newContent as { id: string }[] | undefined) ?? [];
    const newContentIds = new Set(newContentList.map((item) => item.id));

    for (const id of oldContentById.keys()) {
      if (!newContentIds.has(id)) count += 1;
    }

    for (const item of newContentList) {
      const oldItem = oldContentById.get(item.id);
      if (!oldItem) {
        count += 1;
        continue;
      }
      if (JSON.stringify(oldItem) !== JSON.stringify(item)) count += 1;
    }
  }

  return count;
}
