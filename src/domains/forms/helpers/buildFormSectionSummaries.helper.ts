import { FormContent, FormQuestionType, FormSection } from "@app-types/features/form/form.types";

export interface FormFieldSummaryDto {
  id: string;
  contentType: "question" | "title-description" | "image" | "video";
  questionType?: FormQuestionType;
  title: string;
  isRequired: boolean;
  hasScoring: boolean;
}

export interface FormSectionSummaryDto {
  id: string;
  title: string;
  fieldCount: number;
  fields: FormFieldSummaryDto[];
}

const resolveFieldTitle = (content: FormContent): string =>
  content.type === "question" ? content.question : (content.title ?? "");

const summarizeField = (content: FormContent): FormFieldSummaryDto => ({
  id: content.id,
  contentType: content.type,
  questionType: content.type === "question" ? content.questionType : undefined,
  title: resolveFieldTitle(content),
  isRequired: content.type === "question" ? !!content.isRequired : false,
  hasScoring: content.type === "question" && !!content.weight?.enabled,
});

/**
 * Resumo leve de `sections` (id/title/questionType/isRequired/scoring) pra
 * seção "Estrutura do formulário" de EditFormDetailPage — nunca o
 * FormContent/QuestionStructure inteiro (opções, validação, grid etc.), que
 * pertence só ao Form Builder. Ver FormSectionSummary/FormFieldSummary no
 * frontend (resource-overview.types.ts), mesmo shape espelhado aqui.
 */
export function buildFormSectionSummaries(sections: FormSection[] = []): FormSectionSummaryDto[] {
  return sections.map((section) => {
    const fields = (section.content ?? []).map(summarizeField);
    return {
      id: section.id,
      title: section.title ?? "",
      fieldCount: fields.length,
      fields,
    };
  });
}

export default buildFormSectionSummaries;
