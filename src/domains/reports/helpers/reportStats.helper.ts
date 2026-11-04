/**
 * Estatística e agrupamentos PUROS dos relatórios (Fase 7) — sem Mongo, testáveis isoladamente. Nada aqui recalcula a
 * nota: recebe o que a consolidação (Fase 4b) já decidiu e só resume/organiza.
 */

export const roundTo = (value: number, decimals = 2): number => {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
};

export const mean = (values: number[]): number | null => (values.length === 0 ? null : roundTo(values.reduce((sum, v) => sum + v, 0) / values.length));

/**
 * Desvio padrão POPULACIONAL (as avaliações são todas as que existem, não uma amostra) — `null` com menos de 2 valores:
 * um desvio de 0 numa avaliação só diria "consenso total" onde não há com quem divergir.
 */
export const populationStdDev = (values: number[]): number | null => {
    if (values.length < 2) return null;
    const average = values.reduce((sum, v) => sum + v, 0) / values.length;
    const variance = values.reduce((sum, v) => sum + (v - average) ** 2, 0) / values.length;
    return roundTo(Math.sqrt(variance));
};

export interface ScoreHistogramBin {
    label: string;
    from: number;
    to: number;
    count: number;
}

export const HISTOGRAM_BIN_COUNT = 10;

/**
 * Histograma NORMALIZADO 0–10 (RDN §2): cada projeto entra pela nota em percentual ÷ 10, em 10 faixas de 1 ponto
 * ([0,1) … [9,10] — o 10 cheio cai na última). Normalizar deixa eventos com escalas diferentes comparáveis.
 */
export const buildScoreHistogram = (percentages: number[]): ScoreHistogramBin[] => {
    const bins: ScoreHistogramBin[] = Array.from({ length: HISTOGRAM_BIN_COUNT }, (_, index) => ({
        label: `${index}–${index + 1}`,
        from: index,
        to: index + 1,
        count: 0,
    }));
    for (const percentage of percentages) {
        if (!Number.isFinite(percentage)) continue;
        const normalized = Math.min(10, Math.max(0, percentage / 10));
        bins[Math.min(HISTOGRAM_BIN_COUNT - 1, Math.floor(normalized))].count += 1;
    }
    return bins;
};

export const ANONYMOUS_EVALUATOR_PREFIX = "Avaliador";
const UNNAMED_EVALUATOR = "Avaliador sem nome";

/**
 * Como o relatório chama cada avaliador (D7.5). Com `evaluation.anonymous` ligado os nomes somem: "Avaliador N" pela
 * ordem estável dos ids (o mesmo avaliador recebe o mesmo número em TODAS as seções do mesmo relatório — o leitor
 * consegue cruzar nota e comentário sem saber quem é).
 */
export const makeEvaluatorLabeler = (
    evaluatorIds: string[],
    anonymous: boolean,
    names: Map<string, string | null>,
): ((evaluatorId: string) => string) => {
    const order = new Map(Array.from(new Set(evaluatorIds)).sort().map((id, index) => [id, index + 1]));
    return (evaluatorId) => {
        if (anonymous) return `${ANONYMOUS_EVALUATOR_PREFIX} ${order.get(evaluatorId) ?? order.size + 1}`;
        return names.get(evaluatorId)?.trim() || UNNAMED_EVALUATOR;
    };
};

export interface DisciplineRef {
    id: string;
    name: string;
}

export interface DisciplineGroup<T> {
    /** `null` = projetos sem disciplina. */
    id: string | null;
    name: string;
    items: T[];
}

export const NO_DISCIPLINE_NAME = "Sem disciplina";

/**
 * Agrupa por disciplina na ordem em que as disciplinas foram dadas; projeto em N disciplinas aparece em todas (D7.6) e
 * quem não tem nenhuma cai em "Sem disciplina" (último). Grupos vazios não saem.
 */
export const groupByDiscipline = <T extends { disciplineIds: string[] }>(items: T[], disciplines: DisciplineRef[]): DisciplineGroup<T>[] => {
    const groups: DisciplineGroup<T>[] = disciplines.map((discipline) => ({
        id: discipline.id,
        name: discipline.name,
        items: items.filter((item) => item.disciplineIds.includes(discipline.id)),
    }));
    const known = new Set(disciplines.map((discipline) => discipline.id));
    const orphans = items.filter((item) => !item.disciplineIds.some((id) => known.has(id)));
    if (orphans.length > 0) groups.push({ id: null, name: NO_DISCIPLINE_NAME, items: orphans });
    return groups.filter((group) => group.items.length > 0);
};

export interface FormReference {
    title: string | null;
    /** Nota de referência do formulário (escala do formulário); `null` = o formulário não define. */
    reference: number | null;
}

/** `settings.evaluation.setAverageScore` + `averageScore` → referência utilizável (RDN: reuso do campo que já existe no formulário). */
export const resolveFormReference = (form: { title?: string | null; settings?: unknown } | undefined): FormReference => {
    const evaluation = ((form?.settings as { evaluation?: { setAverageScore?: boolean; averageScore?: number } } | null | undefined)?.evaluation ?? {}) as {
        setAverageScore?: boolean;
        averageScore?: number;
    };
    const usable = evaluation.setAverageScore === true && typeof evaluation.averageScore === "number" && Number.isFinite(evaluation.averageScore);
    return { title: form?.title ?? null, reference: usable ? (evaluation.averageScore as number) : null };
};

export interface BelowReferenceRow {
    formId: string;
    formTitle: string | null;
    score: number;
    reference: number;
    /** `reference − score` (> 0). */
    gap: number;
}

/** Formulários do projeto cuja nota ficou ABAIXO da referência do próprio formulário (nota igual à referência não é "atenção"). */
export const findBelowReference = (
    perFormScores: { formId: string; score: number }[],
    references: Map<string, FormReference>,
): BelowReferenceRow[] => {
    const rows: BelowReferenceRow[] = [];
    for (const form of perFormScores) {
        const ref = references.get(form.formId);
        if (!ref || ref.reference === null || !Number.isFinite(form.score)) continue;
        if (form.score < ref.reference) {
            rows.push({ formId: form.formId, formTitle: ref.title, score: form.score, reference: ref.reference, gap: roundTo(ref.reference - form.score) });
        }
    }
    return rows;
};

/** Há ao menos 1 formulário com referência definida? (decide "Não se aplica" × "ninguém abaixo"). */
export const hasAnyReference = (references: Map<string, FormReference>): boolean => Array.from(references.values()).some((ref) => ref.reference !== null);
