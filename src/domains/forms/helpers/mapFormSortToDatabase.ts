import { SortOrder } from "mongoose";

/**
 * Mapeia um sort canônico (recent/nameAsc/nameDesc) para o objeto usado pelo
 * mongoose .sort(). "mostFields" fica de fora — não é um campo persistido em
 * Form, é resolvido à parte em listFormsService cruzando com a contagem de
 * campos de cada formulário (mesmo padrão de "mostProjects" em Discipline).
 */
export function mapFormSortToDatabase(sort?: string): Record<string, SortOrder> | undefined {
  if (!sort) return undefined;

  switch (String(sort).trim()) {
    case "recent":
      return { updatedAt: -1, _id: -1 };
    case "oldest":
      return { updatedAt: 1, _id: 1 };
    case "nameAsc":
    case "alphabetical":
      return { title: 1, _id: 1 };
    case "nameDesc":
      return { title: -1, _id: -1 };
    default:
      return undefined;
  }
}

/** Conta os campos de um form — soma `content` (ou `questions`, para docs legados) de cada seção. */
export function countFormFields(form: { sections?: Array<{ content?: unknown[]; questions?: unknown[] }> }): number {
  return (form.sections ?? []).reduce(
    (sum, section) => sum + (section.content?.length ?? section.questions?.length ?? 0),
    0,
  );
}
