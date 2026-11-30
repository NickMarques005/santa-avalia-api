import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import type { IFormSection } from "@domains/forms/models/form.model.types";
import { isAnsweredValue } from "./scoring/scoreCalculator";
import { resolveFormFlow, toAnswersByQuestionId } from "./formFlow.helper";

/**
 * Extras das listagens de avaliação: a lista NÃO carrega as respostas (peso e privacidade) — manda só
 * quantas perguntas já têm resposta e quantas o formulário tem, o que basta para a barra de progresso. Funções PURAS.
 */

type SectionLike = { content?: { id?: string; type?: string }[] | null };

/** Perguntas que o avaliador vê com as respostas atuais (lógica condicional); sem `answers`, todas contam. */
const resolveActiveQuestionIds = (sections: SectionLike[] | null | undefined, answers: IEvaluationAnswer[] | null | undefined): Set<string> | null => {
    if (!sections) return null;
    return resolveFormFlow(sections as unknown as IFormSection[], toAnswersByQuestionId(answers ?? [])).activeQuestionIds;
};

/** Perguntas do formulário (blocos `type: "question"` de todas as seções); com `answers`, só as visíveis para o avaliador. */
export const countFormQuestions = (sections: SectionLike[] | null | undefined, answers?: IEvaluationAnswer[] | null): number => {
    const active = answers ? resolveActiveQuestionIds(sections, answers) : null;
    return (sections ?? []).reduce(
        (total, section) =>
            total + (section.content ?? []).filter((content) => content?.type === "question" && (!active || (content.id !== undefined && active.has(content.id)))).length,
        0,
    );
};

/** Perguntas com resposta de verdade (vazio, `null` e `""` não contam — `[]` conta, como no calculador). */
export const countAnsweredQuestions = (
    answers: (Pick<IEvaluationAnswer, "answer"> & Partial<Pick<IEvaluationAnswer, "questionId">>)[] | null | undefined,
    sections?: SectionLike[] | null,
): number => {
    const active = sections ? resolveActiveQuestionIds(sections, answers as IEvaluationAnswer[] | null | undefined) : null;
    return (answers ?? []).filter((item) => isAnsweredValue(item.answer) && (!active || (item.questionId !== undefined && active.has(item.questionId)))).length;
};

const toIso = (value: Date | string | null | undefined): string | null => {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/** Fim vigente do evento: o prorrogado quando posterior ao previsto (mesma regra do bundle do detalhe). */
export const resolveEventEndIso = (event: { effectiveEndAt?: Date | string | null; extendedEndAt?: Date | string | null } | null | undefined): string | null => {
    const planned = toIso(event?.effectiveEndAt);
    const extended = toIso(event?.extendedEndAt);
    if (planned && extended) return planned > extended ? planned : extended;
    return planned ?? extended;
};
