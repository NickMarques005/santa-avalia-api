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
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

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
    | "question_moved"
    | "question_scoring_changed"
    /** Agregado: percentuais/pontos que o builder redistribuiu sozinho por causa de mudança na estrutura. */
    | "scoring_rebalanced"
    | "order_changed"
    | "logic_changed"
    | "content_changed"
    | "max_score_changed"
    | "form_scoring_changed";

export interface RevisionChange {
    kind: RevisionChangeKind;
    /** Frase curta com os recursos (seção/pergunta) em `**negrito**` — o front renderiza com MarkupText. */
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
const sectionTitleOf = (section: IFormSection | undefined) => section?.title?.trim() || "Seção sem título";
const byOrder = <T extends { order?: number }>(items: T[]) => [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const plural = (count: number, singular: string, pluralForm: string) => `${count} ${count === 1 ? singular : pluralForm}`;

/** A ordem relativa dos ids que existem nos dois lados mudou? (entradas/saídas não contam como reordenação). */
const orderChanged = (before: string[], after: string[]) => {
    const inAfter = new Set(after);
    const inBefore = new Set(before);
    return before.filter((id) => inAfter.has(id)).join("|") !== after.filter((id) => inBefore.has(id)).join("|");
};

/**
 * Fatia da nota (percentual + pontos máximos). O builder a redistribui sozinho quando a estrutura muda (pergunta entra,
 * sai ou troca de seção; seção entra/sai; escala muda) — por isso fica fora da assinatura "do autor" abaixo.
 */
const shareOf = (weight: { percentage?: number; maxPoints?: number } | null | undefined) => ({
    percentage: weight?.percentage ?? null,
    maxPoints: weight?.maxPoints ?? null,
});

/** Pontuação que o autor define na questão (ligar/desligar, tipo, rubrica, pesos de opção/grade). */
const scoringSignature = (q: IFormQuestion) => ({
    enabled: q.weight?.enabled ?? false,
    scoringType: q.weight?.scoringType ?? null,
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

/** Texto/configuração da seção, com vazio ≡ ausente (o builder alterna `""`/`undefined`/`{}` sem o autor mexer). */
const sectionTextSignature = (s: IFormSection) => ({
    title: s.title?.trim() ?? "",
    description: s.description?.trim() ?? "",
    shuffleQuestions: !!s.settings?.shuffleQuestions,
    showProgress: s.settings?.showProgress ?? null,
});

/**
 * Rascunhos editados antes do recortar/colar manter o id (ou "copiar + excluir") trazem a MESMA pergunta/seção com id
 * novo — viraria "removida + nova" na prévia e as respostas já dadas (casadas por id) se perderiam ao publicar. Casa
 * cada órfã do rascunho com uma órfã idêntica do publicado (pergunta: texto/tipo/opções/config; seção: textos) e
 * devolve o rascunho com os ids publicados, inclusive nas referências (lógica condicional, fluxo "ir para seção").
 * A prévia e a publicação usam o rascunho devolvido — por isso o que vai ao ar é o mesmo que a prévia mostrou.
 */
export const rematchRevisionIds = (published: IFormSection[], draft: IFormSection[]): IFormSection[] => {
    const idMap = new Map<string, string>();
    const pair = <T>(
        oldItems: T[],
        newItems: T[],
        idOf: (item: T) => string,
        signatureOf: (item: T) => unknown,
    ) => {
        const newIds = new Set(newItems.map(idOf));
        const oldIds = new Set(oldItems.map(idOf));
        const pool = new Map<string, string[]>();
        for (const item of oldItems) {
            if (newIds.has(idOf(item))) continue;
            const key = stableStringify(signatureOf(item));
            pool.set(key, [...(pool.get(key) ?? []), idOf(item)]);
        }
        for (const item of newItems) {
            if (oldIds.has(idOf(item))) continue;
            const oldId = pool.get(stableStringify(signatureOf(item)))?.shift();
            if (oldId) idMap.set(idOf(item), oldId);
        }
    };

    pair(published, draft, (s) => s.id, sectionTextSignature);
    const questionList = (sections: IFormSection[]) => [...questionsOf(sections).values()].map(({ question }) => question);
    pair(questionList(published), questionList(draft), (q) => q.id, (q) => {
        const { id: _id, ...rest } = contentSignature(q);
        return rest;
    });
    if (idMap.size === 0) return draft;

    // Troca qualquer string igual a um id remapeado (ids são nanoid: não colidem com texto).
    const remap = (value: unknown): unknown => {
        if (typeof value === "string") return idMap.get(value) ?? value;
        if (Array.isArray(value)) return value.map(remap);
        if (value && typeof value === "object" && !(value instanceof Date) && Object.getPrototypeOf(value) === Object.prototype) {
            return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v)]));
        }
        return value;
    };
    return remap(draft) as IFormSection[];
};

const isManualScored =(q: IFormQuestion | undefined) => !!q?.weight?.enabled && q.weight.scoringType === "manual";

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
            message: "O modo da nota final (calculada, manual ou sem nota) não pode mudar com o evento em andamento — volte ao modo da versão publicada.",
        });
    }
    if (resolveMaxScore(published) !== resolveMaxScore(draft)) {
        changes.push({
            kind: "max_score_changed",
            title: `Escala da nota: ${bold(resolveMaxScore(published))} → ${bold(resolveMaxScore(draft))}`,
        });
        affectsGrades = true;
    }
    if (!same(published.scoring, draft.scoring)) {
        changes.push({ kind: "form_scoring_changed", title: "Configuração de pontuação do formulário" });
        affectsGrades = true;
    }

    const oldSections = new Map(published.sections.map((s) => [s.id, s]));
    const newSections = new Map(draft.sections.map((s) => [s.id, s]));
    // Questões casam por id onde quer que estejam: trocar de seção é MOVER, não remover + criar.
    const oldQuestions = questionsOf(published.sections);
    const newQuestions = questionsOf(draft.sections);

    // Estrutura: seções que ganharam/perderam pergunta (os pesos delas são redistribuídos pelo builder).
    const reshapedSections = new Set<string>();
    for (const [id, { sectionId }] of newQuestions) {
        const before = oldQuestions.get(id);
        if (before?.sectionId === sectionId) continue;
        reshapedSections.add(sectionId);
        if (before) reshapedSections.add(before.sectionId);
    }
    for (const [id, { sectionId }] of oldQuestions) if (!newQuestions.has(id)) reshapedSections.add(sectionId);
    const sectionSetChanged =
        published.sections.some((s) => !newSections.has(s.id)) || draft.sections.some((s) => !oldSections.has(s.id));

    let rebalancedQuestions = 0;
    let rebalancedSections = 0;

    // Seções.
    for (const section of draft.sections) {
        const old = oldSections.get(section.id);
        const title = sectionTitleOf(section);
        if (!old) {
            changes.push({ kind: "section_added", title: bold(title), sectionId: section.id });
            continue;
        }
        if ((old.weight?.enabled ?? false) !== (section.weight?.enabled ?? false)) {
            changes.push({ kind: "question_scoring_changed", title: `Peso da seção ${bold(title)}`, sectionId: section.id });
            affectsGrades = true;
        } else if (!same(shareOf(old.weight), shareOf(section.weight))) {
            affectsGrades = true;
            // Recalculado pelo builder: seção entrou/saiu, a seção ganhou/perdeu pergunta, ou só os pontos máximos
            // acompanharam a escala (percentual igual).
            const automatic =
                sectionSetChanged || reshapedSections.has(section.id) || old.weight?.percentage === section.weight?.percentage;
            if (automatic) rebalancedSections++;
            else changes.push({ kind: "question_scoring_changed", title: `Peso da seção ${bold(title)}`, sectionId: section.id });
        }
        if (!same(old.flow ?? old.endAction ?? null, section.flow ?? section.endAction ?? null)) {
            changes.push({ kind: "logic_changed", title: `Fluxo da seção ${bold(title)}`, sectionId: section.id });
            affectsGrades = true;
        }
        if (!same(sectionTextSignature(old), sectionTextSignature(section))) {
            const renamed = (old.title?.trim() ?? "") !== (section.title?.trim() ?? "");
            changes.push({
                kind: "section_edited",
                title: renamed ? `${bold(sectionTitleOf(old))} → ${bold(title)}` : bold(title),
                sectionId: section.id,
            });
        }
        const blocksOf = (s: IFormSection) => (s.content ?? []).filter((c) => c.type !== "question");
        if (!same(blocksOf(old), blocksOf(section))) {
            changes.push({ kind: "content_changed", title: `Textos/mídias da seção ${bold(title)}`, sectionId: section.id });
        }
    }
    for (const section of published.sections) {
        if (!newSections.has(section.id)) {
            changes.push({ kind: "section_removed", title: bold(sectionTitleOf(section)), sectionId: section.id });
            affectsGrades = true;
        }
    }

    // Ordem (sem contar o que entrou, saiu ou trocou de seção). A ordem das seções decide o fluxo ⇒ pode mexer na nota.
    if (orderChanged(byOrder(published.sections).map((s) => s.id), byOrder(draft.sections).map((s) => s.id))) {
        changes.push({ kind: "order_changed", title: "Ordem das seções" });
        affectsGrades = true;
    }
    const questionIdsOf = (s: IFormSection) => byOrder(s.content ?? []).filter((c) => c.type === "question").map((c) => c.id);
    for (const section of draft.sections) {
        const old = oldSections.get(section.id);
        if (old && orderChanged(questionIdsOf(old), questionIdsOf(section))) {
            changes.push({ kind: "order_changed", title: `Ordem das perguntas em ${bold(sectionTitleOf(section))}`, sectionId: section.id });
        }
    }

    // Questões.
    for (const [id, { question, sectionId }] of newQuestions) {
        if (!oldQuestions.has(id)) {
            addedQuestionIds.push(id);
            changes.push({ kind: "question_added", title: bold(titleOf(question)), questionId: id, sectionId });
            affectsGrades = true;
        }
    }

    /** Percentual mexido à mão numa seção sem mudança de estrutura — agrupado por seção (o builder rebalanceia as vizinhas). */
    const manualShares = new Map<string, { questionId: string; title: string; answeredCount: number }[]>();

    for (const [id, { question: old, sectionId: oldSectionId }] of oldQuestions) {
        const used = usage.get(id);
        const answeredCount = used?.answeredCount ?? 0;
        const nextEntry = newQuestions.get(id);

        if (!nextEntry) {
            changes.push({ kind: "question_removed", title: bold(titleOf(old)), questionId: id, answeredCount });
            if (answeredCount > 0) removedAnsweredQuestions.push({ questionId: id, title: titleOf(old), answeredCount });
            affectsGrades = true;
            continue;
        }

        const next = nextEntry.question;
        const sectionId = nextEntry.sectionId;
        const title = titleOf(next);
        const block = (code: RevisionBlockCode, message: string) => blocks.push({ code, message, questionId: id, questionTitle: title });

        if (sectionId !== oldSectionId) {
            changes.push({
                kind: "question_moved",
                title: `${bold(title)}: ${bold(sectionTitleOf(oldSections.get(oldSectionId)))} → ${bold(sectionTitleOf(newSections.get(sectionId)))}`,
                questionId: id,
                sectionId,
                answeredCount,
            });
            // Passa a contar no peso (e no fluxo) de outra seção.
            affectsGrades = true;
        }

        if (answeredCount > 0) {
            if (old.questionType !== next.questionType) {
                block("QUESTION_TYPE_CHANGED", `${bold(title)} já tem respostas: o tipo da pergunta não pode mudar — volte ao tipo original ou crie uma pergunta nova e remova esta.`);
            }
            if (CHOICE_TYPES.has(old.questionType) && used) {
                const nextOptionIds = new Set((next.options ?? []).map((o) => o.id));
                const removedInUse = [...used.optionIds].filter((optionId) => optionId !== OTHER_OPTION_ID && !nextOptionIds.has(optionId));
                if (removedInUse.length > 0) {
                    block("OPTION_IN_USE_REMOVED", `${bold(title)}: uma opção já marcada por avaliadores foi removida — edite o texto dela em vez de removê-la.`);
                }
                if (used.optionIds.has(OTHER_OPTION_ID) && !next.optionsConfig?.allowOther) {
                    block("OTHER_OPTION_IN_USE_REMOVED", `${bold(title)}: a opção "Outro" já foi usada e não pode ser desativada — ative-a de novo.`);
                }
            }
            if (GRID_TYPES.has(old.questionType) && used) {
                const rows = next.grid?.rows?.length ?? 0;
                const cols = next.grid?.cols?.length ?? 0;
                const oldRows = old.grid?.rows?.length ?? 0;
                const oldCols = old.grid?.cols?.length ?? 0;
                // A resposta é por posição: encolher (ou reordenar a partir de uma remoção) desloca o que já foi marcado.
                if (rows < oldRows || cols < oldCols || used.maxRowIndex >= rows || used.maxColIndex >= cols) {
                    block("GRID_ITEM_IN_USE_REMOVED", `${bold(title)} já tem respostas: linhas/colunas da grade só podem ser renomeadas ou acrescentadas no fim.`);
                }
            }
            if (SCALE_TYPES.has(old.questionType) && old.questionType === next.questionType && !same(scaleBounds(old), scaleBounds(next))) {
                block("SCALE_CHANGED_WITH_ANSWERS", `${bold(title)} já tem respostas: o mínimo/máximo da escala não pode mudar — volte aos valores originais ou crie uma pergunta nova e remova esta.`);
            }
            if (isManualScored(next) && !same(manualSignature(old), manualSignature(next))) {
                block(
                    "MANUAL_SCORING_CHANGED_WITH_ANSWERS",
                    isManualScored(old)
                        ? `${bold(title)} é pontuada manualmente e já tem respostas: os pontos e a rubrica não podem mudar — volte à pontuação original ou crie uma pergunta nova e remova esta.`
                        : `${bold(title)} já tem respostas: ela não pode passar a ser pontuada manualmente (ninguém lhe deu pontos) — crie uma pergunta nova com pontuação manual.`,
                );
            }
        }

        if (!same(scoringSignature(old), scoringSignature(next))) {
            changes.push({ kind: "question_scoring_changed", title: bold(title), questionId: id, answeredCount });
            affectsGrades = true;
        } else if (!same(shareOf(old.weight), shareOf(next.weight))) {
            affectsGrades = true;
            const automatic =
                reshapedSections.has(sectionId) || reshapedSections.has(oldSectionId) || old.weight?.percentage === next.weight?.percentage;
            if (automatic) rebalancedQuestions++;
            else manualShares.set(sectionId, [...(manualShares.get(sectionId) ?? []), { questionId: id, title, answeredCount }]);
        }
        if (!same(old.conditional?.visibleIf ?? null, next.conditional?.visibleIf ?? null)) {
            changes.push({ kind: "logic_changed", title: `Condição de ${bold(title)}`, questionId: id });
            affectsGrades = true;
        }
        if (!same(contentSignature(old), contentSignature(next))) {
            changes.push({ kind: "question_edited", title: bold(title), questionId: id, answeredCount });
        }
    }

    for (const [sectionId, list] of manualShares) {
        const [first] = list;
        changes.push(
            list.length === 1
                ? { kind: "question_scoring_changed", title: bold(first.title), questionId: first.questionId, answeredCount: first.answeredCount }
                : {
                      kind: "question_scoring_changed",
                      title: `Distribuição dos pesos em ${bold(sectionTitleOf(newSections.get(sectionId)))} (${plural(list.length, "pergunta", "perguntas")})`,
                      sectionId,
                  },
        );
    }

    if (rebalancedQuestions > 0 || rebalancedSections > 0) {
        const parts = [
            rebalancedQuestions > 0 ? bold(plural(rebalancedQuestions, "pergunta", "perguntas")) : "",
            rebalancedSections > 0 ? bold(plural(rebalancedSections, "seção", "seções")) : "",
        ].filter(Boolean);
        changes.push({ kind: "scoring_rebalanced", title: `Peso recalculado automaticamente em ${parts.join(" e ")} pela mudança na estrutura` });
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
