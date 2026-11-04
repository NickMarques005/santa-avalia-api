/**
 * Motor de consolidação (Fase 4b) — funções PURAS (sem Mongo), testáveis isoladamente.
 *
 * Regras fechadas no kickoff da 4b:
 *  - consome `finalPercentage` (snapshot do envio, 0–100) — nunca `finalGrade` cru: formulários com escalas
 *    diferentes só se somam em percentual; avaliação sem percentual (`none`) ou descartada fica FORA de tudo;
 *  - 1 formulário: média simples ou ponderada por `consolidationWeight` do avaliador. Peso NÃO definido (null) vale a MÉDIA
 *    dos pesos definidos — quem entra sem configuração (ex.: vínculo aberto) conta como um avaliador médio, não some; peso 0
 *    explícito exclui o avaliador. Se NINGUÉM tem peso positivo, cai na média simples e sinaliza `weightsFallback`;
 *  - outlier = avaliação cujo desvio da média consolidada do formulário, em PONTOS da escala do formulário, atinge
 *    `outlierThresholdPoints` (convertido pelo `maxScore`). Só sinaliza — o organizador decide descartar. Só vale com
 *    ≥ 3 avaliações concluídas (com 2 sempre destoariam entre si); a descartada continua listada (pode ser restaurada);
 *  - projeto: formulários com nota somados por `relativeWeight` RENORMALIZADO entre os que têm nota (peso ausente = 0 se
 *    algum formulário do projeto tem peso; ninguém com peso ⇒ partes iguais);
 *  - round efetivo de um vínculo = o ÚLTIMO round com ≥ 1 avaliação válida;
 *  - ranking: maior percentual primeiro; EMPATE = mesma posição ("1, 1, 3") — não inventamos critério de desempate.
 */
import { DEFAULT_MAX_SCORE, roundGrade } from "../scoring/gradeMode.helper";

export type ConsolidationMethod = "simpleMean" | "weightedMean";

/** Menor nº de avaliações concluídas (descartadas incluídas) para sinalizar outlier. */
export const MIN_EVALUATIONS_FOR_OUTLIER = 3;

export interface ConsolidationEvaluationInput {
    id: string;
    evaluatorId: string;
    round: number;
    /** Snapshot do envio (0–100); `null` = avaliação sem nota. */
    finalPercentage: number | null;
    discarded: boolean;
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Avaliação que entra na média: tem percentual e não foi descartada. */
export const isValidEvaluation = (evaluation: Pick<ConsolidationEvaluationInput, "finalPercentage" | "discarded">): boolean =>
    !evaluation.discarded && isNumber(evaluation.finalPercentage);

/** Último round com ≥ 1 avaliação válida (`null` = nenhum round tem nota ainda). */
export const pickEffectiveRound = (evaluations: ConsolidationEvaluationInput[]): number | null => {
    let best: number | null = null;
    for (const evaluation of evaluations) {
        if (!isValidEvaluation(evaluation)) continue;
        if (best === null || evaluation.round > best) best = evaluation.round;
    }
    return best;
};

export interface ConsolidationEntry {
    evaluationId: string;
    evaluatorId: string;
    percentage: number;
    /** Nota em pontos da escala do formulário. */
    grade: number;
    /** Desvio da média consolidada, em pontos da escala do formulário (`null` sem média ou sem avaliações suficientes). */
    deviation: number | null;
    /** Peso usado na média (1 na simples). */
    weight: number;
    outlier: boolean;
    discarded: boolean;
}

export interface AssignmentConsolidation {
    /** Média consolidada (0–100, 2 casas) — `null` quando nenhuma avaliação é válida. */
    percentage: number | null;
    /** Mesma média na escala do formulário. */
    score: number | null;
    method: ConsolidationMethod;
    /** Método realmente aplicado (ponderada sem nenhum peso positivo vira simples). */
    effectiveMethod: ConsolidationMethod;
    weightsFallback: boolean;
    considered: number;
    discarded: number;
    entries: ConsolidationEntry[];
    outlierEvaluationIds: string[];
}

export interface ConsolidateAssignmentInput {
    /** Só avaliações `completed` (com ou sem nota) do round consolidado. */
    evaluations: ConsolidationEvaluationInput[];
    method: ConsolidationMethod;
    /** `consolidationWeight` por avaliador (id string). */
    weightByEvaluator?: Map<string, number | null | undefined>;
    /** Limite em pontos da escala do formulário; ausente/≤ 0 desliga a detecção. */
    outlierThresholdPoints?: number | null;
    maxScore: number;
}

const pointsOf = (percentage: number, maxScore: number): number => roundGrade((percentage / 100) * maxScore);

export const consolidateAssignment = (input: ConsolidateAssignmentInput): AssignmentConsolidation => {
    const { evaluations, method, weightByEvaluator, outlierThresholdPoints } = input;
    const maxScore = input.maxScore > 0 ? input.maxScore : DEFAULT_MAX_SCORE;

    const graded = evaluations.filter((evaluation) => isNumber(evaluation.finalPercentage));
    const valid = graded.filter((evaluation) => !evaluation.discarded);

    /** `null` = peso não definido. */
    const configuredWeight = (evaluatorId: string): number | null => {
        const weight = weightByEvaluator?.get(evaluatorId);
        return isNumber(weight) ? Math.max(0, weight) : null;
    };
    const positiveWeights = valid.map((evaluation) => configuredWeight(evaluation.evaluatorId)).filter((weight): weight is number => weight !== null && weight > 0);
    const anyPositiveWeight = positiveWeights.length > 0;
    const averageWeight = anyPositiveWeight ? positiveWeights.reduce((sum, weight) => sum + weight, 0) / positiveWeights.length : 1;
    const rawWeight = (evaluatorId: string): number => configuredWeight(evaluatorId) ?? averageWeight;
    const useWeights = method === "weightedMean" && anyPositiveWeight;
    const weightsFallback = method === "weightedMean" && !anyPositiveWeight && valid.length > 0;
    const weightOf = (evaluatorId: string): number => (useWeights ? rawWeight(evaluatorId) : 1);

    let percentage: number | null = null;
    if (valid.length > 0) {
        const totalWeight = valid.reduce((sum, evaluation) => sum + weightOf(evaluation.evaluatorId), 0);
        const weighted = valid.reduce((sum, evaluation) => sum + (evaluation.finalPercentage as number) * weightOf(evaluation.evaluatorId), 0);
        percentage = roundGrade(weighted / totalWeight);
    }

    const threshold = isNumber(outlierThresholdPoints) && outlierThresholdPoints > 0 ? outlierThresholdPoints : null;
    const canFlag = threshold !== null && percentage !== null && graded.length >= MIN_EVALUATIONS_FOR_OUTLIER;

    const entries: ConsolidationEntry[] = graded.map((evaluation) => {
        const entryPercentage = evaluation.finalPercentage as number;
        const deviation = percentage === null ? null : roundGrade(((entryPercentage - percentage) / 100) * maxScore);
        const outlier = canFlag && deviation !== null && Math.abs(deviation) >= (threshold as number);
        return {
            evaluationId: evaluation.id,
            evaluatorId: evaluation.evaluatorId,
            percentage: entryPercentage,
            grade: pointsOf(entryPercentage, maxScore),
            deviation,
            weight: weightOf(evaluation.evaluatorId),
            outlier,
            discarded: evaluation.discarded,
        };
    });

    return {
        percentage,
        score: percentage === null ? null : pointsOf(percentage, maxScore),
        method,
        effectiveMethod: useWeights ? "weightedMean" : "simpleMean",
        weightsFallback,
        considered: valid.length,
        discarded: graded.length - valid.length,
        entries,
        outlierEvaluationIds: entries.filter((entry) => entry.outlier).map((entry) => entry.evaluationId),
    };
};

export interface FormScoreInput {
    formAssignmentId: string;
    formId: string;
    round: number;
    /** `FormAssignment.relativeWeight` (bruto, como cadastrado). */
    relativeWeight: number | null;
    maxScore: number;
    consolidation: AssignmentConsolidation;
}

export interface ProjectFormScore {
    formAssignmentId: string;
    formId: string;
    round: number;
    /** Peso aplicado (0–100), renormalizado entre os formulários com nota — soma 100. 0 = formulário fora da soma. */
    relativeWeight: number;
    maxScore: number;
    percentage: number;
    score: number;
    evaluationsCount: number;
    discardedCount: number;
    outlierEvaluationIds: string[];
}

export interface ProjectConsolidation {
    finalPercentage: number | null;
    displayScore: number | null;
    displayMaxScore: number;
    perFormScores: ProjectFormScore[];
    evaluationsCount: number;
}

/** Escala de exibição da nota do projeto: a escala comum dos formulários com nota; escalas diferentes ⇒ padrão (10). */
export const resolveDisplayMaxScore = (maxScores: number[]): number => {
    if (maxScores.length === 0) return DEFAULT_MAX_SCORE;
    const first = maxScores[0];
    return maxScores.every((value) => value === first) ? first : DEFAULT_MAX_SCORE;
};

export const consolidateProject = (forms: FormScoreInput[]): ProjectConsolidation => {
    const graded = forms.filter((form) => form.consolidation.percentage !== null);
    const displayMaxScore = resolveDisplayMaxScore(graded.map((form) => form.maxScore));
    if (graded.length === 0) {
        return { finalPercentage: null, displayScore: null, displayMaxScore, perFormScores: [], evaluationsCount: 0 };
    }

    const rawWeight = (form: FormScoreInput): number => (isNumber(form.relativeWeight) && form.relativeWeight > 0 ? form.relativeWeight : 0);
    const anyWeighted = graded.some((form) => rawWeight(form) > 0);
    const weights = graded.map((form) => (anyWeighted ? rawWeight(form) : 1));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);

    const perFormScores: ProjectFormScore[] = graded.map((form, index) => ({
        formAssignmentId: form.formAssignmentId,
        formId: form.formId,
        round: form.round,
        relativeWeight: roundGrade((weights[index] / totalWeight) * 100),
        maxScore: form.maxScore,
        percentage: form.consolidation.percentage as number,
        score: form.consolidation.score as number,
        evaluationsCount: form.consolidation.considered,
        discardedCount: form.consolidation.discarded,
        outlierEvaluationIds: form.consolidation.outlierEvaluationIds,
    }));

    const finalPercentage = roundGrade(
        graded.reduce((sum, form, index) => sum + (form.consolidation.percentage as number) * weights[index], 0) / totalWeight,
    );

    return {
        finalPercentage,
        displayScore: roundGrade((finalPercentage / 100) * displayMaxScore),
        displayMaxScore,
        perFormScores,
        evaluationsCount: perFormScores.reduce((sum, form) => sum + form.evaluationsCount, 0),
    };
};

export interface RankableResult {
    projectId: string;
    finalPercentage: number | null;
    name?: string | null;
}

export interface RankedResult<T extends RankableResult> {
    item: T;
    /** `null` = projeto sem nota (fora do ranking). */
    rank: number | null;
    /** Há outro projeto com a MESMA nota (mesma posição). */
    tied: boolean;
}

const compareNames = (a?: string | null, b?: string | null): number => (a ?? "").localeCompare(b ?? "", "pt-BR", { sensitivity: "base" });

/** Ranking por competição ("1, 1, 3"): com nota primeiro (maior→menor, empate por nome só para ordem estável), sem nota por último. */
export const rankResults = <T extends RankableResult>(items: T[]): RankedResult<T>[] => {
    const scored = items.filter((item) => isNumber(item.finalPercentage));
    const unscored = items.filter((item) => !isNumber(item.finalPercentage));

    scored.sort((a, b) => (b.finalPercentage as number) - (a.finalPercentage as number) || compareNames(a.name, b.name));
    unscored.sort((a, b) => compareNames(a.name, b.name));

    const countByScore = new Map<number, number>();
    for (const item of scored) countByScore.set(item.finalPercentage as number, (countByScore.get(item.finalPercentage as number) ?? 0) + 1);

    const ranked: RankedResult<T>[] = [];
    let previousScore: number | null = null;
    let previousRank = 0;
    scored.forEach((item, index) => {
        const score = item.finalPercentage as number;
        const rank = score === previousScore ? previousRank : index + 1;
        previousScore = score;
        previousRank = rank;
        ranked.push({ item, rank, tied: (countByScore.get(score) ?? 0) > 1 });
    });
    for (const item of unscored) ranked.push({ item, rank: null, tied: false });
    return ranked;
};
