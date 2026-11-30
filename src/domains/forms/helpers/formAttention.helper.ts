import type { FilterQuery } from "mongoose";
import type { Form, FormAttentionReason } from "@app-types/features/form/form.types";

/**
 * Por que o form do evento está "Em atenção" — fonte única dos motivos em cada item da listagem e da Visão
 * Geral. `buildFormAttentionClause` é a mesma regra como filtro do Mongo (precisa bater com esta).
 */
export const getFormAttentionReasons = (
  form: Pick<Form, "status" | "sectionsCount" | "projects">,
): FormAttentionReason[] => {
  const reasons: FormAttentionReason[] = [];
  if (form.status === "published" && !form.sectionsCount) {
    reasons.push({ code: "no-sections", message: "Formulário publicado sem nenhuma seção." });
  }
  if (form.status === "draft" && !form.projects?.length) {
    reasons.push({ code: "no-project", message: "Rascunho sem vínculo com nenhum projeto." });
  }
  return reasons;
};

/** Filtro "Em atenção": publicado sem seção OU rascunho fora de `linkedFormIds` (forms com vínculo no evento). */
export const buildFormAttentionClause = (linkedFormIds: string[]): FilterQuery<unknown> => ({
  $or: [
    { status: "published", sections: { $size: 0 } },
    { status: "draft", _id: { $nin: linkedFormIds } },
  ],
});
