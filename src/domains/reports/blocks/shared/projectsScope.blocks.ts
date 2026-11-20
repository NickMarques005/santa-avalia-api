/**
 * Blocos dos relatórios que olham VÁRIOS projetos (ranking, lista de avaliações, distribuição, participação…). Não
 * sabem se a origem é evento ou apresentação: recebem uma visão neutra (`ScopeView`) já com o ranking do escopo. O que
 * só um contexto tem (consolidação, outliers, nota de corte) fica no builder do contexto.
 */
import { ReportBlockDefinition } from "@app-types/features/report/report.types";
import { ReportColumn, ReportPart, ReportRow, ReportSection, infoNote, noDataSection, notApplicableSection } from "../../documents/reportDocument.types";
import { DisciplineRef, buildScoreHistogram, groupByDiscipline, makeEvaluatorLabeler, mean, roundTo } from "../../helpers/reportStats.helper";
import { OriginNoun, RANKING_COLUMNS, RankingRow, rankRows, rankingTableRow, summarizeScores } from "./reportBlocks.shared";

export interface ScopeView {
    origin: OriginNoun;
    /** Ranking do ESCOPO do relatório (já filtrado pela disciplina), com a posição de cada projeto. */
    rows: RankingRow[];
    disciplines: DisciplineRef[];
    /** `filters.disciplineId` — restringe o relatório a essa disciplina. */
    filterDiscipline: DisciplineRef | null;
    groupBy: "project" | "discipline" | null;
    /** Nota de cada formulário por projeto (na escala exibida no ranking). */
    perFormScoresByProject: Map<string, { formId: string; score: number | null }[]>;
    formTitles: Map<string, string | null>;
}

export const disciplineNameMap = (disciplines: DisciplineRef[]): Map<string, string> => new Map(disciplines.map((discipline) => [discipline.id, discipline.name]));

const formTitleOf = (view: Pick<ScopeView, "formTitles">, formId: string): string => view.formTitles.get(formId)?.trim() || "Formulário";

/** Uma coluna de nota por formulário do escopo — só quando há mais de um (com um só, a "Nota" do ranking já é a dele). */
export const formScoreColumns = (view: Pick<ScopeView, "perFormScoresByProject" | "formTitles">, projectIds: Set<string>): ReportColumn[] => {
    const formIds = new Set<string>();
    for (const projectId of projectIds) for (const score of view.perFormScoresByProject.get(projectId) ?? []) formIds.add(score.formId);
    if (formIds.size < 2) return [];
    return Array.from(formIds)
        .map((formId) => ({ formId, title: formTitleOf(view, formId) }))
        .sort((a, b) => a.title.localeCompare(b.title, "pt-BR", { sensitivity: "base" }))
        .map(({ formId, title }) => ({ key: `form:${formId}`, label: `Nota · ${title}`, kind: "score" as const, align: "right" as const, weight: 1 }));
};

export const formScoreCells = (view: Pick<ScopeView, "perFormScoresByProject">, projectId: string): ReportRow =>
    Object.fromEntries((view.perFormScoresByProject.get(projectId) ?? []).map((score) => [`form:${score.formId}`, score.score]));

/** Colunas que um contexto acrescenta ao ranking (ex.: "Situação" pela nota de corte), antes da "Observação". */
export interface RankingExtension {
    columns: ReportColumn[];
    cells: (row: RankingRow) => ReportRow;
}

/** Tabela no formato do ranking (posição, projeto, disciplinas, nota de cada form, nota, %…). */
export const rankingTable = (view: ScopeView, extension?: RankingExtension) => {
    const names = disciplineNameMap(view.disciplines);
    const perForm = formScoreColumns(view, new Set(view.rows.map((row) => row.projectId)));
    const columns = [...RANKING_COLUMNS.slice(0, 3), ...perForm, ...RANKING_COLUMNS.slice(3, -1), ...(extension?.columns ?? []), ...RANKING_COLUMNS.slice(-1)];
    const toRow = (row: RankingRow): ReportRow => ({ ...rankingTableRow(row, names), ...formScoreCells(view, row.projectId), ...extension?.cells(row) });
    return { columns, toRow };
};

/** Tabelas do ranking: uma só, ou uma por disciplina com a posição DENTRO da disciplina (`groupBy: "discipline"`, D7.6). */
export const rankingParts = (view: ScopeView, extension?: RankingExtension): ReportPart[] => {
    const { columns, toRow } = rankingTable(view, extension);
    if (view.groupBy !== "discipline") {
        return [{ type: "table", columns, rows: view.rows.map(toRow) }];
    }
    return groupByDiscipline(view.rows, view.disciplines).flatMap((group): ReportPart[] => [
        { type: "heading", text: group.name },
        { type: "table", columns, rows: rankRows(group.items).map(toRow) },
    ]);
};

export const projectRankingBlock = (definition: ReportBlockDefinition, view: ScopeView, extension?: RankingExtension): ReportSection => {
    if (view.rows.length === 0) return noDataSection(definition.id, definition.label, `${view.origin.the} não tem projetos no escopo deste relatório.`);
    return {
        id: definition.id,
        title: definition.label,
        parts: [...rankingParts(view, extension), infoNote("Empates dividem a posição (1, 1, 3). Projetos sem nota ficam no fim e não entram no ranking.")],
    };
};

/** Uma avaliação concluída (válida ou descartada) — base da lista "Avaliações realizadas". */
export interface ScopeEvaluationRecord {
    projectId: string;
    evaluatorId: string;
    formId: string;
    finalGrade: number | null;
    finalPercentage: number | null;
    discarded: boolean;
    submittedAt: string | null;
}

export interface EvaluationsListData {
    records: ScopeEvaluationRecord[];
    projectNames: Map<string, string>;
    evaluatorNames: Map<string, string | null>;
    /** Avaliadores saem como "Avaliador N" e sem a hora do envio (D7.5). */
    anonymous: boolean;
    /** Cabeçalho da nota (ex.: "Nota (0–10)" quando todas estão na escala da origem). */
    gradeLabel?: string;
}

export const evaluationsListBlock = (definition: ReportBlockDefinition, view: ScopeView, data: EvaluationsListData): ReportSection => {
    const scopeProjectIds = new Set(view.rows.map((row) => row.projectId));
    const records = data.records.filter((record) => scopeProjectIds.has(record.projectId));
    if (records.length === 0) return noDataSection(definition.id, definition.label, "nenhuma avaliação concluída neste escopo.");
    const { anonymous } = data;
    const label = makeEvaluatorLabeler(Array.from(new Set(records.map((record) => record.evaluatorId))), anonymous, data.evaluatorNames);
    const collator = (a: unknown, b: unknown) => String(a).localeCompare(String(b), "pt-BR", { sensitivity: "base", numeric: true });

    const tableRows: ReportRow[] = records
        .map((record) => ({
            project: data.projectNames.get(record.projectId) ?? "Projeto removido",
            evaluator: label(record.evaluatorId),
            form: formTitleOf(view, record.formId),
            status: record.discarded ? "Descartada" : record.finalPercentage === null ? "Sem nota" : "Válida",
            grade: record.finalGrade,
            percent: record.finalPercentage,
            // A hora do envio identificaria quem avaliou num evento anônimo.
            submittedAt: anonymous ? null : record.submittedAt,
        }))
        .sort((a, b) => collator(a.project, b.project) || collator(a.evaluator, b.evaluator) || collator(a.form, b.form));

    return {
        id: definition.id,
        title: definition.label,
        parts: [
            {
                type: "table",
                columns: [
                    { key: "project", label: "Projeto", weight: 3 },
                    { key: "evaluator", label: "Avaliador", weight: 2.2 },
                    { key: "form", label: "Formulário", weight: 2.5 },
                    { key: "status", label: "Situação", weight: 1.2 },
                    { key: "grade", label: data.gradeLabel ?? "Nota", kind: "score", align: "right", weight: 0.8 },
                    { key: "percent", label: "Percentual", kind: "percent", align: "right", weight: 1 },
                    ...(anonymous ? [] : [{ key: "submittedAt", label: "Enviada em", kind: "date" as const, weight: 1.5 }]),
                ],
                rows: tableRows,
            },
            infoNote(`Descartadas não entram na nota do projeto.${anonymous ? " Avaliadores anônimos: os nomes não são divulgados." : ""}`),
        ],
    };
};

export const scoreDistributionBlock = (definition: ReportBlockDefinition, view: ScopeView): ReportSection => {
    const percentages = view.rows.filter((row) => row.finalPercentage !== null).map((row) => row.finalPercentage as number);
    if (percentages.length === 0) return noDataSection(definition.id, definition.label, "nenhum projeto tem nota ainda.");
    return {
        id: definition.id,
        title: definition.label,
        parts: [
            {
                type: "columnChart",
                title: "Projetos por faixa de nota (escala normalizada de 0 a 10)",
                bins: buildScoreHistogram(percentages).map((bin) => ({ label: bin.label, value: bin.count })),
                xLabel: "Faixa de nota",
                yLabel: "Projetos",
            },
            infoNote("Cada projeto entra pela nota em percentual dividida por 10, o que torna comparáveis formulários com escalas diferentes."),
        ],
    };
};

/** Contagem de avaliações por (projeto, avaliador, status) — o relatório soma o que o escopo pedir. */
export interface EvaluationCountRow {
    projectId: string;
    evaluatorId: string;
    status: string;
    count: number;
    /** Quantas dessas foram iniciadas depois do fim da sessão do vínculo (resposta atrasada). */
    lateCount?: number;
    /** Veio de um vínculo aberto que o avaliador pegou (apresentação), em vez de designação da gestão. */
    open?: boolean;
}

export const PENDING_STATUSES = new Set(["scheduled", "available", "in_progress"]);
export const NOT_DONE_STATUSES = new Set(["not_evaluated", "no_show"]);

export interface ParticipationData {
    evaluationRows: EvaluationCountRow[];
    /** Nome por avaliador. NÃO é anonimizado aqui (D7.5). */
    evaluatorNames: Map<string, string | null>;
    /** Origem ainda em andamento: as pendentes podem ser concluídas. */
    inProgress: boolean;
    /** Mostra quantas vieram de vínculo aberto (só onde existe essa distinção). */
    showOpenClaims?: boolean;
}

export const evaluatorParticipationBlock = (definition: ReportBlockDefinition, view: ScopeView, data: ParticipationData): ReportSection => {
    const scopeProjectIds = new Set(view.rows.map((row) => row.projectId));
    const byEvaluator = new Map<string, { assigned: number; completed: number; pending: number; notDone: number; open: number }>();
    for (const row of data.evaluationRows) {
        if (!scopeProjectIds.has(row.projectId)) continue;
        const entry = byEvaluator.get(row.evaluatorId) ?? { assigned: 0, completed: 0, pending: 0, notDone: 0, open: 0 };
        entry.assigned += row.count;
        if (row.open) entry.open += row.count;
        if (row.status === "completed") entry.completed += row.count;
        else if (PENDING_STATUSES.has(row.status)) entry.pending += row.count;
        else if (NOT_DONE_STATUSES.has(row.status)) entry.notDone += row.count;
        byEvaluator.set(row.evaluatorId, entry);
    }
    if (byEvaluator.size === 0) return noDataSection(definition.id, definition.label, "nenhuma avaliação foi atribuída neste escopo.");

    const tableRows: ReportRow[] = Array.from(byEvaluator.entries())
        .map(([evaluatorId, entry]) => ({
            evaluator: data.evaluatorNames.get(evaluatorId)?.trim() || "Avaliador sem nome",
            assigned: entry.assigned,
            completed: entry.completed,
            pending: entry.pending,
            notDone: entry.notDone,
            open: entry.open,
            completion: entry.assigned > 0 ? roundTo((entry.completed / entry.assigned) * 100, 1) : null,
        }))
        .sort((a, b) => b.pending - a.pending || String(a.evaluator).localeCompare(String(b.evaluator), "pt-BR", { sensitivity: "base" }));
    return {
        id: definition.id,
        title: definition.label,
        parts: [
            {
                type: "table",
                columns: [
                    { key: "evaluator", label: "Avaliador", weight: 3 },
                    { key: "assigned", label: "Atribuídas", kind: "integer", align: "right" },
                    ...(data.showOpenClaims ? [{ key: "open", label: "Por vínculo aberto", kind: "integer" as const, align: "right" as const }] : []),
                    { key: "completed", label: "Concluídas", kind: "integer", align: "right" },
                    { key: "pending", label: "Pendentes", kind: "integer", align: "right" },
                    { key: "notDone", label: "Não realizadas", kind: "integer", align: "right" },
                    { key: "completion", label: "Conclusão", kind: "percent", align: "right" },
                ],
                rows: tableRows,
            },
            ...(data.showOpenClaims ? [infoNote("\"Por vínculo aberto\" = avaliações que o próprio avaliador pegou; o resto foi designado pela gestão.")] : []),
            ...(data.inProgress ? [infoNote(`${view.origin.label} em andamento: as pendentes ainda podem ser concluídas.`)] : []),
        ],
    };
};

export const unevaluatedProjectsBlock = (definition: ReportBlockDefinition, view: ScopeView, projectsWithCompletedEvaluation: Set<string>): ReportSection => {
    const names = disciplineNameMap(view.disciplines);
    const missing = view.rows.filter((row) => !projectsWithCompletedEvaluation.has(row.projectId));
    if (missing.length === 0) {
        return { id: definition.id, title: definition.label, parts: [infoNote("Todos os projetos têm ao menos uma avaliação concluída.")] };
    }
    return {
        id: definition.id,
        title: definition.label,
        parts: [
            {
                type: "table",
                columns: [
                    { key: "project", label: "Projeto", weight: 3 },
                    { key: "disciplines", label: "Disciplinas", weight: 2 },
                ],
                rows: [...missing]
                    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }))
                    .map((row) => ({ project: row.name, disciplines: row.disciplineIds.map((id) => names.get(id)).filter(Boolean).join(", ") || null })),
            },
        ],
    };
};

export const disciplineBreakdownBlock = (definition: ReportBlockDefinition, view: ScopeView): ReportSection => {
    if (view.filterDiscipline) {
        return notApplicableSection(definition.id, definition.label, "o relatório já está restrito a uma disciplina.");
    }
    if (view.disciplines.length <= 1) {
        return notApplicableSection(
            definition.id,
            definition.label,
            view.disciplines.length === 0 ? `${view.origin.the} não tem disciplinas.` : `${view.origin.the} tem uma única disciplina.`,
        );
    }
    const groups = groupByDiscipline(view.rows, view.disciplines);
    const scale = summarizeScores(view.rows).scale;
    return {
        id: definition.id,
        title: definition.label,
        parts: [
            {
                type: "table",
                columns: [
                    { key: "discipline", label: "Disciplina", weight: 3 },
                    { key: "projects", label: "Projetos", kind: "integer", align: "right" },
                    { key: "graded", label: "Com nota", kind: "integer", align: "right" },
                    { key: "average", label: "Média", kind: "percent", align: "right" },
                    { key: "highest", label: "Maior", kind: "percent", align: "right" },
                    { key: "lowest", label: "Menor", kind: "percent", align: "right" },
                    { key: "evaluations", label: "Avaliações", kind: "integer", align: "right" },
                ],
                rows: groups.map((group) => {
                    const summary = summarizeScores(group.items);
                    return {
                        discipline: group.name,
                        projects: group.items.length,
                        graded: summary.graded,
                        average: summary.averagePercent,
                        highest: summary.highestPercent,
                        lowest: summary.lowestPercent,
                        evaluations: group.items.reduce((total, row) => total + row.evaluationsCount, 0),
                    };
                }),
            },
            infoNote(`Projetos em mais de uma disciplina contam em todas.${scale !== null ? ` Percentuais sobre a escala 0–${scale}.` : ""}`),
        ],
    };
};

/** "Top N posições": quem empata na posição de corte entra junto, em vez de ser cortado pela ordem alfabética. */
export const topNBlock = (
    definition: ReportBlockDefinition,
    rows: RankingRow[],
    topN: number,
    table: { columns: ReportColumn[]; toRow: (row: RankingRow) => ReportRow },
): ReportSection => {
    const ranked = rows.filter((row) => row.rank !== null);
    if (ranked.length === 0) return noDataSection(definition.id, definition.label, "nenhum projeto tem nota ainda.");
    const top = ranked.filter((row) => (row.rank as number) <= topN);
    return {
        id: definition.id,
        title: `${definition.label} (${topN})`,
        parts: [
            { type: "table", columns: table.columns, rows: top.map(table.toRow), highlightRows: top.map((_, index) => index) },
            ...(top.length > topN ? [infoNote(`Há empate na posição de corte: ${top.length} projetos aparecem.`)] : []),
        ],
    };
};

/** Aproveitamento médio por critério (seção) de UM formulário, projeto a projeto — base da "Comparação por critério". */
export interface CriteriaForm {
    formId: string;
    formTitle: string | null;
    /** Critérios na ordem do formulário. */
    criteria: { id: string; title: string }[];
    /** projeto → critério → aproveitamento médio (%) entre as avaliações válidas. */
    percentByProject: Map<string, Map<string, number>>;
}

export const criteriaComparisonBlock = (definition: ReportBlockDefinition, rows: RankingRow[], criteriaForms: CriteriaForm[]): ReportSection => {
    const forms = criteriaForms.filter((form) => form.criteria.length > 0);
    if (forms.length === 0) return noDataSection(definition.id, definition.label, "nenhum formulário avaliado tem critérios (seções) com nota.");
    const parts: ReportPart[] = [];
    for (const form of forms) {
        const projectRows = rows.filter((row) => form.percentByProject.has(row.projectId));
        if (projectRows.length === 0) continue;
        const cells = (projectId: string) => Object.fromEntries(form.criteria.map((criterion) => [criterion.id, form.percentByProject.get(projectId)?.get(criterion.id) ?? null]));
        const averages = Object.fromEntries(
            form.criteria.map((criterion) => [
                criterion.id,
                mean(projectRows.map((row) => form.percentByProject.get(row.projectId)?.get(criterion.id)).filter((value): value is number => value !== undefined)),
            ]),
        );
        parts.push({ type: "heading", text: form.formTitle?.trim() || "Formulário sem título" });
        parts.push({
            type: "table",
            columns: [
                { key: "rank", label: "Posição", kind: "integer", align: "center", weight: 0.7 },
                { key: "project", label: "Projeto", weight: 3 },
                ...form.criteria.map((criterion) => ({ key: criterion.id, label: criterion.title, kind: "percent" as const, align: "right" as const, weight: 1.2 })),
            ],
            rows: [...projectRows.map((row) => ({ rank: row.rank, project: row.name, ...cells(row.projectId) })), { project: "Média dos projetos", ...averages }],
            totalRows: [projectRows.length],
        });
    }
    if (parts.length === 0) return noDataSection(definition.id, definition.label, "nenhum projeto do escopo tem avaliações com critérios.");
    parts.push(infoNote("Aproveitamento médio de cada critério (seção) entre as avaliações válidas do projeto, em % dos pontos possíveis."));
    return { id: definition.id, title: definition.label, parts };
};
