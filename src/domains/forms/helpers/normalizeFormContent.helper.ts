import { FormQuestionType } from "@domains/forms/models/form.model.types";

/**
 * Campos de `IQuestionStructure` que só fazem sentido pra um subconjunto de
 * `questionType` — os demais nunca deveriam ser persistidos (vazios ou não)
 * numa pergunta de outro tipo. Fora dessa lista, todo campo de pergunta
 * (question, isRequired, description, hasInlineImage, inlineImage,
 * placeholder, validation, conditional, weight, rubric, meta) é comum a
 * qualquer questionType e nunca é removido aqui.
 */
const QUESTION_TYPE_FIELDS: Partial<Record<FormQuestionType, string[]>> = {
  file_upload: ["fileConfig"],
  multiple_choice_grid: ["grid", "gridWeights"],
  checkbox_grid: ["grid", "gridWeights"],
  multiple_choice: ["options", "optionsConfig"],
  checkboxes: ["options", "optionsConfig"],
  dropdown: ["options", "optionsConfig"],
  linear_scale: ["scale", "min", "max", "step"],
  rating: ["scale"],
  number: ["min", "max", "step"],
};

/** União de todos os campos listados em QUESTION_TYPE_FIELDS — os únicos candidatos a remoção dentro de type:"question". */
const SCOPED_QUESTION_FIELDS = Array.from(new Set(Object.values(QUESTION_TYPE_FIELDS).flat()));

/** Campos exclusivos de type:"question" — nunca fazem sentido em "title-description"/"image". */
const QUESTION_ONLY_FIELDS = [
  "questionType",
  "question",
  "isRequired",
  "hasInlineImage",
  "inlineImage",
  "placeholder",
  "options",
  "optionsConfig",
  "validation",
  "scale",
  "fileConfig",
  "grid",
  "gridWeights",
  "min",
  "max",
  "step",
  "conditional",
  "weight",
  "rubric",
  "meta",
];

function stripFields(item: Record<string, unknown>, fields: string[]): Record<string, unknown> {
  if (fields.length === 0) return item;
  const out = { ...item };
  for (const field of fields) delete out[field];
  return out;
}

/**
 * Remove de um item de `section.content` os campos que não se aplicam ao seu
 * `type`/`questionType` (ex: `grid`/`fileConfig` vazios numa pergunta de
 * texto, ou qualquer campo de pergunta num item `image`/`title-description`).
 * Aplicado no save (`updateFormService`) pra forms `type:"single"` — o schema
 * Mongoose continua único/não-discriminado por design, então quem garante
 * "só os campos que o item realmente usa" é esta normalização.
 */
export function normalizeFormContentItem(item: Record<string, unknown>): Record<string, unknown> {
  if (item.type !== "question") {
    return stripFields(item, QUESTION_ONLY_FIELDS);
  }

  const questionType = item.questionType as FormQuestionType | undefined;
  const allowed = new Set(questionType ? QUESTION_TYPE_FIELDS[questionType] ?? [] : []);
  const toStrip = SCOPED_QUESTION_FIELDS.filter((field) => !allowed.has(field));
  return stripFields(item, toStrip);
}

export function normalizeFormSections(sections: Record<string, unknown>[]): Record<string, unknown>[] {
  return sections.map((section) => {
    const content = section.content;
    if (!Array.isArray(content)) return section;
    return {
      ...section,
      content: content.map((item) =>
        item && typeof item === "object" ? normalizeFormContentItem(item as Record<string, unknown>) : item,
      ),
    };
  });
}
