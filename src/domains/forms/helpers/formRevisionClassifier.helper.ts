/**
 * Revisão do formulário com o evento em andamento (PLANO_REVISAO_FORM_EM_ANDAMENTO, R2) — decisão PURA, sem Mongo.
 * Compara a versão publicada com o rascunho (casando por id de seção/questão/opção) contra o uso real das respostas
 * e devolve: o que mudou (prévia), o que é proibido (bloqueios) e o que a publicação precisa fazer (questões novas,
 * removidas com resposta, renotar). É a fonte única da prévia (`GET …/revision/diff`) e da publicação.
 *
 * Regra de ouro: nada pode mudar o SIGNIFICADO de uma resposta já dada. Por isso, em questão com resposta:
 *  - o tipo não muda; opção marcada não some (nem "Outro" marcado); escala numérica (mín/máx) não muda;
 *  - grade guarda a resposta por POSIÇÃO (índice): linhas/colunas só podem ser renomeadas no lugar ou acrescentadas
 *    no fim — remover desloca as respostas;
 *  - questão de pontuação MANUAL guarda pontos absolutos: peso/pontos máximos/rubrica não mudam (e uma questão não
 *    passa a ser manual, pois ninguém lhe deu pontos).
 * O modo da nota final (calculada/manual/sem nota) nunca muda numa revisão.
 */
import type {
    IFormQuestion,
    IFormScoringConfig,
    IFormSection,
    IFormSettings,
} from "@app-types/models/form.model.types";
import type { EvaluationStatus, IEvaluationAnswer } from "@app-types/models/evaluation.model.types";
import { isEmptyAnswer, OTHER_OPTION_ID, toOptionId } from "@domains/evaluations/utils/answerValidation.helper";
import { resolveGradeMode, resolveMaxScore } from "@domains/evaluations/utils/scoring/gradeMode.helper";

export interface RevisionFormSide {
    sections: IFormSection[];
    settings?: IFormSettings | null;
    scoring?: IFormScoringConfig | null;
}

/** Uso das respostas de UMA questão, somando todas as avaliações do form (rascunhos e enviadas). */
export interface QuestionAnswerUsage {
    answeredCount: number;
    /** Ids de opção marcados (choice) — "Outro" entra como `__other__`. */
    optionIds: Set<string>;
    /** Maior índice de linha/coluna respondido (grade); -1 = nenhum. */
    maxRowIndex: number;
    maxColIndex: number;
}

export type AnswerUsage = Map<string, QuestionAnswerUsage>;

export type RevisionBlockCode =
    | "GRADE_MODE_CHANGED"
    | "QUESTION_TYPE_CHANGED"
    | "OPTION_IN_USE_REMOVED"
    | "OTHER_OPTION_IN_USE_REMOVED"
    | "GRID_ITEM_IN_USE_REMOVED"
    | "SCALE_CHANGED_WITH_ANSWERS"
    | "MANUAL_SCORING_CHANGED_WITH_ANSWERS";

export interface RevisionBlock {
    code: RevisionBlockCode;
    message: string;
    questionId?: string;
    questionTitle?: string;
}

export type RevisionChangeKind =
    | "section_added"
    | "section_removed"
    | "section_edited"
    | "question_added"
    | "question_removed"
    | "question_edited"
    | "question_scoring_changed"
    | "logic_changed"
    | "content_changed"
    | "max_score_changed"
    | "form_scoring_changed";

export interface RevisionChange {
    kind: RevisionChangeKind;
    title: string;
    sectionId?: string;
    questionId?: string;
    /** Questão removida/editada: quantas avaliações já a responderam. */
    answeredCount?: number;
}

export interface FormRevisionClassification {
    hasChanges: boolean;
    changes: RevisionChange[];
    blocks: RevisionBlock[];
    /** Questões que só existem no rascunho — "não aplicáveis" (ou reabrir) para as avaliações já enviadas. */
    addedQuestionIds: string[];
    /** Removidas que já têm resposta — a publicação exige confirmação. */
    removedAnsweredQuestions: { questionId: string; title: string; answeredCount: number }[];
    /** A nota das enviadas pode mudar (pontuação, lógica, questões novas/removidas, escala) ⇒ renotar. */
    affectsGrades: boolean;
}

// ─── uso das respostas ────────────────────────────────────────────────────────────────────────────────────────────

const GRID_TYPES = new Set(["multiple_choice_grid", "checkbox_grid"]);
const CHOICE_TYPES = new Set(["multiple_choice", "checkboxes", "dropdown"]);
const SCALE_TYPES = new Set(["linear_scale", "rating"]);

const cellColIndex = (cellId: unknown): number => {
    if (typeof cellId !== "string") return -1;
    const index = Number(cellId.slice(cellId.lastIndexOf("-") + 1));
    return Number.isInteger(index) ? index : -1;
};

/** Junta o uso das respostas de todas as avaliações do form (qualquer status: rascunho também é trabalho do avaliador). */
export const collectAnswerUsage = (evaluations: { status?: EvaluationStatus; answers?: IEvaluationAnswer[] | null }[]): AnswerUsage => {
    const usage: AnswerUsage = new Map();
    for (const evaluation of evaluations) {
        for (const answer of evaluation.answers ?? []) {
            if (isEmptyAnswer(answer.answer)) continue;
            let entry = usage.get(answer.questionId);
            if (!entry) {
                entry = { answeredCount: 0, optionIds: new Set(), maxRowIndex: -1, maxColIndex: -1 };
                usage.set(answer.questionId, entry);
            }
            entry.answeredCount++;
            const value = answer.answer as unknown;
            if (typeof value === "string") entry.optionIds.add(String(toOptionId(value)));
            else if (Array.isArray(value)) value.forEach((item) => typeof item === "string" && entry!.optionIds.add(String(toOptionId(item))));
            else if (value && typeof value === "object") {
                for (const [rowKey, cell] of Object.entries(value as Record<string, unknown>)) {
                    if (isEmptyAnswer(cell)) continue;
                    const row = Number(rowKey);
                    if (Number.isInteger(row)) entry.maxRowIndex = Math.max(entry.maxRowIndex, row);
                    for (const c of Array.isArray(cell) ? cell : [cell]) entry.maxColIndex = Math.max(entry.maxColIndex, cellColIndex(c));
                }
            }
        }
    }
    return usage;
};

// ─── comparação ───────────────────────────────────────────────────────────────────────────────────────────────────

/** JSON estável (chaves ordenadas, sem `_id`, `undefined` omitido): Mongo/Yjs não garantem a ordem das chaves. */
export const stableStringify = (value: unknown): string =>
    JSON.stringify(value, (_key, v) => {
        if (v && typeof v === "object" && !Array.isArray(v)) {
            return Object.keys(v)
                .filter((k) => k !== "_id" && (v as Record<string, unknown>)[k] !== undefined)
                .sort()
                .reduce<Record<string, unknown>>((acc, k) => {
                    acc[k] = (v as Record<string, unknown>)[k];
                    return acc;
                }, {});
        }
        return v;
    }) ?? "";

const same = (a: unknown, b: unknown) => stableStringify(a ?? null) === stableStringify(b ?? null);

const questionsOf = (sections: IFormSection[]) => {
    const map = new Map<string, { question: IFormQuestion; sectionId: string }>();
    for (const section of sections) {
        for (const content of section.content ?? []) {
            if (content.type === "question") map.set(content.id, { question: content as IFormQuestion, sectionId: section.id });
        }
    }
    return map;
};

const titleOf = (question: IFormQuestion) => question.question?.trim() || "Pergunta sem título";

/** Tudo o que pesa na nota de uma questão. */
const scoringSignature = (q: IFormQuestion) => ({
    weight: q.weight ?? null,
    rubric: q.rubric ?? null,
    gridWeights: q.gridWeights ?? null,
    optionWeights: (q.options ?? []).map((o) => [o.id, o.weight ?? null]),
    otherWeight: q.optionsConfig?.otherWeight ?? null,
});

/** O resto da questão (texto, opções, validação, …) sem pontuação nem lógica — muda só o que o avaliador lê. */
const contentSignature = (q: IFormQuestion) => {
    const { weight: _w, rubric: _r, gridWeights: _g, conditional: _c, order: _o, ...rest } = q;
    return { ...rest, options: (q.options ?? []).map(({ weight: _ow, ...option }) => option) };
};

const isManualScored = (q: IFormQuestion | undefined) => !!q?.weight?.enabled && q.weight.scoringType === "manual";

const manualSignature = (q: IFormQuestion) => ({
    enabled: q.weight?.enabled ?? false,
    scoringType: q.weight?.scoringType ?? null,
    maxPoints: q.weight?.maxPoints ?? null,
    rubricEnabled: q.rubric?.enabled ?? false,
    levels: [...(q.rubric?.levels ?? [])].map((l) => [l.id, l.points]).sort(([a], [b]) => String(a).localeCompare(String(b))),
});

const scaleBounds = (q: IFormQuestion) => {
    const scale = (q.scale ?? {}) as Record<string, unknown>;
    return { min: scale.min ?? null, max: scale.max ?? null };
};

export const classifyFormRevision = (
    published: RevisionFormSide,
    draft: RevisionFormSide,
    usage: AnswerUsage,
): FormRevisionClassification => {
    const changes: RevisionChange[] = [];
    const blocks: RevisionBlock[] = [];
    const addedQuestionIds: string[] = [];
    const removedAnsweredQuestions: FormRevisionClassification["removedAnsweredQuestions"] = [];
    let affectsGrades = false;

    // Modo/escala da nota.
    if (resolveGradeMode(published.settings) !== resolveGradeMode(draft.settings)) {
        blocks.push({
            code: "GRADE_MODE_CHANGED",
            message: "O modo da nota final (calculada, manual ou sem nota) não pode mudar com o evento em andamento.",
        });
    }
    if (resolveMaxScore(published) !== resolveMaxScore(draft)) {
        changes.push({ kind: "max_score_changed", title: `Escala da nota: ${resolveMaxScore(published)} → ${resolveMaxScore(draft)}` });
        affectsGrades = true;
    }
    if (!same(published.scoring, draft.scoring)) {
        changes.push({ kind: "form_scoring_changed", title: "Configuração de pontuação do formulário" });
        affectsGrades = true;
    }

    // Seções.
    const oldSections = new Map(published.sections.map((s) => [s.id, s]));
    const newSections = new Map(draft.sections.map((s) => [s.id, s]));
    for (const section of draft.sections) {
        const old = oldSections.get(section.id);
        const title = section.title?.trim() || "Seção sem título";
        if (!old) {
            changes.push({ kind: "section_added", title, sectionId: section.id });
            continue;
        }
        if (!same(old.weight, section.weight)) {
            changes.push({ kind: "question_scoring_changed", title: `Peso da seção "${title}"`, sectionId: section.id });
            affectsGrades = true;
        }
        if (!same(old.flow ?? old.endAction ?? null, section.flow ?? section.endAction ?? null)) {
            changes.push({ kind: "logic_changed", title: `Fluxo da seção "${title}"`, sectionId: section.id });
            affectsGrades = true;
        }
        if (old.title !== section.title || old.description !== section.description || !same(old.settings, section.settings)) {
            changes.push({ kind: "section_edited", title, sectionId: section.id });
        }
        const blocksOf = (s: IFormSection) => (s.content ?? []).filter((c) => c.type !== "question");
        if (!same(blocksOf(old), blocksOf(section))) changes.push({ kind: "content_changed", title: `Textos/mídias da seção "${title}"`, sectionId: section.id });
    }
    for (const section of published.sections) {
        if (!newSections.has(section.id)) {
            changes.push({ kind: "section_removed", title: section.title?.trim() || "Seção sem título", sectionId: section.id });
            affectsGrades = true;
        }
    }

    // Questões.
    const oldQuestions = questionsOf(published.sections);
    const newQuestions = questionsOf(draft.sections);

    for (const [id, { question, sectionId }] of newQuestions) {
        if (!oldQuestions.has(id)) {
            addedQuestionIds.push(id);
            changes.push({ kind: "question_added", title: titleOf(question), questionId: id, sectionId });
            affectsGrades = true;
        }
    }

    for (const [id, { question: old }] of oldQuestions) {
        const used = usage.get(id);
        const answeredCount = used?.answeredCount ?? 0;
        const next = newQuestions.get(id)?.question;

        if (!next) {
            changes.push({ kind: "question_removed", title: titleOf(old), questionId: id, answeredCount });
            if (answeredCount > 0) removedAnsweredQuestions.push({ questionId: id, title: titleOf(old), answeredCount });
            affectsGrades = true;
            continue;
        }

        const title = titleOf(next);
        const block = (code: RevisionBlockCode, message: string) => blocks.push({ code, message, questionId: id, questionTitle: title });

        if (answeredCount > 0) {
            if (old.questionType !== next.questionType) {
                block("QUESTION_TYPE_CHANGED", `"${title}" já tem respostas: o tipo da pergunta não pode mudar.`);
            }
            if (CHOICE_TYPES.has(old.questionType) && used) {
                const nextOptionIds = new Set((next.options ?? []).map((o) => o.id));
                const removedInUse = [...used.optionIds].filter((optionId) => optionId !== OTHER_OPTION_ID && !nextOptionIds.has(optionId));
                if (removedInUse.length > 0) {
                    block("OPTION_IN_USE_REMOVED", `"${title}": uma opção já marcada por avaliadores foi removida — edite o texto dela em vez de removê-la.`);
                }
                if (used.optionIds.has(OTHER_OPTION_ID) && !next.optionsConfig?.allowOther) {
                    block("OTHER_OPTION_IN_USE_REMOVED", `"${title}": a opção "Outro" já foi usada e não pode ser desativada.`);
                }
            }
            if (GRID_TYPES.has(old.questionType) && used) {
                const rows = next.grid?.rows?.length ?? 0;
                const cols = next.grid?.cols?.length ?? 0;
                const oldRows = old.grid?.rows?.length ?? 0;
                const oldCols = old.grid?.cols?.length ?? 0;
                // A resposta é por posição: encolher (ou reordenar a partir de uma remoção) desloca o que já foi marcado.
                if (rows < oldRows || cols < oldCols || used.maxRowIndex >= rows || used.maxColIndex >= cols) {
                    block("GRID_ITEM_IN_USE_REMOVED", `"${title}" já tem respostas: linhas/colunas da grade só podem ser renomeadas ou acrescentadas no fim.`);
                }
            }
            if (SCALE_TYPES.has(old.questionType) && old.questionType === next.questionType && !same(scaleBounds(old), scaleBounds(next))) {
                block("SCALE_CHANGED_WITH_ANSWERS", `"${title}" já tem respostas: o mínimo/máximo da escala não pode mudar.`);
            }
            if (isManualScored(next) && !same(manualSignature(old), manualSignature(next))) {
                block(
                    "MANUAL_SCORING_CHANGED_WITH_ANSWERS",
                    isManualScored(old)
                        ? `"${title}" é pontuada manualmente e já tem respostas: os pontos e a rubrica não podem mudar.`
                        : `"${title}" já tem respostas: ela não pode passar a ser pontuada manualmente (ninguém lhe deu pontos).`,
                );
            }
        }

        if (!same(scoringSignature(old), scoringSignature(next))) {
            changes.push({ kind: "question_scoring_changed", title, questionId: id, answeredCount });
            affectsGrades = true;
        }
        if (!same(old.conditional?.visibleIf ?? null, next.conditional?.visibleIf ?? null)) {
            changes.push({ kind: "logic_changed", title: `Condição de "${title}"`, questionId: id });
            affectsGrades = true;
        }
        if (!same(contentSignature(old), contentSignature(next))) {
            changes.push({ kind: "question_edited", title, questionId: id, answeredCount });
        }
    }

    return {
        hasChanges: changes.length > 0 || blocks.length > 0,
        changes,
        blocks,
        addedQuestionIds,
        removedAnsweredQuestions,
        affectsGrades,
    };
};
