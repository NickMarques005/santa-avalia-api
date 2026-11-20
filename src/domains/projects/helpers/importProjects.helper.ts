import { userSafeMessage } from "@utils/errors";
import { nameKey } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import { DisciplineService } from "@domains/discipline/services/discipline.services";

export type ImportProjectsResult = {
  created: { index: number; id: string; name: string }[];
  skipped: { index: number; name: string; reason: string }[];
  createdDisciplines: string[];
};

type ImportItem = { name: string; disciplineNames?: string[] };

/**
 * Núcleo da importação CSV (evento e apresentação): ignora nomes já existentes
 * ou repetidos no lote (sem acento/caixa), resolve/cria as disciplinas citadas
 * e cria os projetos um a um — falha de um item não aborta os demais.
 */
export async function runProjectImport<T extends ImportItem>(opts: {
  items: T[];
  existingNames: string[];
  owner: { eventId?: string | null; presentationId?: string | null };
  createdBy: string;
  create: (item: Omit<T, "disciplineNames">, disciplineIds: string[]) => Promise<{ id: string; name: string }>;
}): Promise<ImportProjectsResult> {
  const result: ImportProjectsResult = { created: [], skipped: [], createdDisciplines: [] };
  const taken = new Set(opts.existingNames.map(nameKey));

  const accepted: { index: number; item: T }[] = [];
  opts.items.forEach((item, index) => {
    const key = nameKey(item.name);
    if (taken.has(key)) {
      result.skipped.push({ index, name: item.name, reason: "Já existe um projeto com esse nome." });
      return;
    }
    taken.add(key);
    accepted.push({ index, item });
  });

  const disciplines = await DisciplineService.resolveDisciplinesByNameService(
    opts.owner,
    accepted.flatMap(({ item }) => item.disciplineNames ?? []),
    opts.createdBy,
  );
  result.createdDisciplines = disciplines.created;

  for (const { index, item } of accepted) {
    const { disciplineNames = [], ...rest } = item;
    const keys = [...new Set(disciplineNames.map(nameKey))];
    const failedKey = keys.find((k) => disciplines.failed.has(k));
    if (failedKey) {
      const label = disciplineNames.find((n) => nameKey(n) === failedKey);
      result.skipped.push({ index, name: item.name, reason: `Disciplina "${label}": ${disciplines.failed.get(failedKey)}` });
      continue;
    }
    try {
      const created = await opts.create(rest, keys.map((k) => disciplines.ids.get(k)!));
      result.created.push({ index, id: created.id, name: created.name });
    } catch (err) {
      result.skipped.push({ index, name: item.name, reason: userSafeMessage(err, "Erro ao criar projeto") });
    }
  }

  return result;
}
