/**
 * Lógica condicional do formulário: dado o formulário e as respostas, quais seções o avaliador percorre e quais
 * questões ele vê. É a fonte única do que "conta" numa avaliação — obrigatórias, validação e nota só olham as questões
 * ativas (seção percorrida E questão visível). Função pura; o front mantém uma cópia com os mesmos casos de teste.
 */
import type {
    IConditionGroup,
    IFormCondition,
    IFormContent,
    IFormQuestion,
    IFormSection,
    ISectionAction,
    IVisibilityRule,
} from "@domains/forms/models/form.model.types";
import { isEmptyAnswer, toOptionId } from "./answerValidation.helper";

export interface FormFlowResult {
    /** Seções percorridas, na ordem do fluxo. */
    reachableSectionIds: Set<string>;
    /** Questões vistas pelo avaliador (seção percorrida e regra de visibilidade satisfeita). */
    activeQuestionIds: Set<string>;
}

export type AnswersByQuestionId = ReadonlyMap<string, unknown>;

export const toAnswersByQuestionId = (answers: { questionId: string; answer?: unknown }[]): Map<string, unknown> =>
    new Map(answers.map((a) => [a.questionId, a.answer]));

/** Array legado vira `{ match: "all" }`; regra vazia/ausente não restringe nada. */
export const normalizeVisibilityRule = (rule: IVisibilityRule | undefined): IConditionGroup | undefined => {
    if (!rule) return undefined;
    const group: IConditionGroup = Array.isArray(rule) ? { match: "all", conditions: rule } : rule;
    return group.conditions?.length ? group : undefined;
};

/** Ação do fim da seção quando nenhuma regra decide: `flow.default`, senão o `endAction` legado. */
export const getDefaultSectionAction = (section: IFormSection): ISectionAction =>
    section.flow?.default ?? (section.endAction === "submit" ? { type: "submit" } : { type: "continue" });

const sortedContent = (section: IFormSection): IFormContent[] => [...section.content].sort((a, b) => a.order - b.order);

const normalizeAnswer = (value: unknown): unknown => (Array.isArray(value) ? value.map(toOptionId) : toOptionId(value));

const sameValue = (a: unknown, b: unknown): boolean => String(a).toLowerCase() === String(b).toLowerCase();

const toNumber = (value: unknown): number | null => {
    if (typeof value === "boolean" || value === "" || value === null || value === undefined) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
};

const isEqual = (answer: unknown, expected: unknown): boolean => {
    if (Array.isArray(answer)) return answer.length === 1 && sameValue(answer[0], expected);
    const left = toNumber(answer);
    const right = toNumber(expected);
    return left !== null && right !== null ? left === right : sameValue(answer, expected);
};

const isContained = (answer: unknown, expected: unknown): boolean => {
    if (Array.isArray(answer)) return answer.some((item) => sameValue(item, expected));
    if (typeof answer === "string") return answer.toLowerCase().includes(String(expected).toLowerCase());
    return false;
};

const compareNumbers = (answer: unknown, expected: unknown, test: (a: number, b: number) => boolean): boolean => {
    const left = toNumber(answer);
    const right = toNumber(expected);
    return left !== null && right !== null && test(left, right);
};

/**
 * `sourceActive` = a questão de origem foi vista. Origem oculta/não percorrida satisfaz só `is_empty` — o resto é falso
 * (cadeia transitiva: quem depende de uma questão oculta também fica oculto).
 */
export const evaluateCondition = (condition: IFormCondition, answer: unknown, sourceActive: boolean): boolean => {
    if (condition.operator === "is_empty") return !sourceActive || isEmptyAnswer(answer);
    if (!sourceActive) return false;
    if (condition.operator === "is_answered") return !isEmptyAnswer(answer);

    const normalized = normalizeAnswer(answer);
    const expected = condition.value;
    switch (condition.operator) {
        case "equals":
            return isEqual(normalized, expected);
        case "not_equals":
            return !isEqual(normalized, expected);
        case "contains":
            return isContained(normalized, expected);
        case "not_contains":
            return !isContained(normalized, expected);
        case "gt":
            return compareNumbers(normalized, expected, (a, b) => a > b);
        case "gte":
            return compareNumbers(normalized, expected, (a, b) => a >= b);
        case "lt":
            return compareNumbers(normalized, expected, (a, b) => a < b);
        case "lte":
            return compareNumbers(normalized, expected, (a, b) => a <= b);
        default:
            return false;
    }
};

export const evaluateConditionGroup = (
    group: IConditionGroup,
    answers: AnswersByQuestionId,
    activeQuestionIds: ReadonlySet<string>,
): boolean => {
    const test = (c: IFormCondition) => evaluateCondition(c, answers.get(c.questionId), activeQuestionIds.has(c.questionId));
    return group.match === "any" ? group.conditions.some(test) : group.conditions.every(test);
};

const resolveSectionAction = (
    section: IFormSection,
    answers: AnswersByQuestionId,
    activeQuestionIds: ReadonlySet<string>,
): ISectionAction => {
    for (const rule of section.flow?.rules ?? []) {
        if (rule.when?.conditions?.length && evaluateConditionGroup(rule.when, answers, activeQuestionIds)) return rule.then;
    }
    return getDefaultSectionAction(section);
};

export function resolveFormFlow(sections: IFormSection[], answers: AnswersByQuestionId): FormFlowResult {
    const reachableSectionIds = new Set<string>();
    const activeQuestionIds = new Set<string>();

    let index = 0;
    while (index >= 0 && index < sections.length) {
        const section = sections[index];
        reachableSectionIds.add(section.id);

        // Em ordem: a origem de uma condição só pode ser uma questão já avaliada (anterior), então não há ciclo.
        for (const content of sortedContent(section)) {
            if (content.type !== "question") continue;
            const rule = normalizeVisibilityRule((content as IFormQuestion).conditional?.visibleIf);
            if (!rule || evaluateConditionGroup(rule, answers, activeQuestionIds)) activeQuestionIds.add(content.id);
        }

        const action = resolveSectionAction(section, answers, activeQuestionIds);
        if (action.type === "submit") break;
        if (action.type === "goto") {
            const target = sections.findIndex((s) => s.id === action.sectionId);
            // Só para frente: alvo inexistente ou anterior (laço) cai no comportamento de continuar.
            index = target > index ? target : index + 1;
        } else {
            index += 1;
        }
    }

    return { reachableSectionIds, activeQuestionIds };
}
