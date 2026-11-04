import type { EventResultItemDto } from "@domains/evaluations/dtos/consolidation.dto";
import type { ConsolidationMethod } from "@domains/evaluations/utils/consolidation/consolidation.helper";
import {
    ReportColumn,
    ReportSection,
    ReportRow,
    infoNote,
    noDataSection,
    notApplicableSection,
} from "../documents/reportDocument.types";
import {
    DisciplineRef,
    FormReference,
    buildScoreHistogram,
    findBelowReference,
    groupByDiscipline,
    hasAnyReference,
    makeEvaluatorLabeler,
    roundTo,
} from "../helpers/reportStats.helper";
import {
    BlockBuilder,
    METHOD_LABEL,
    RANKING_COLUMNS,
    RankingBase,
    RankingRow,
    assembleSections,
    kv,
    rankRows,
    rankingTableRow,
    summarizeScores,
} from "./reportBlocks.shared";

export interface EventReportProject {
    id: string;
    name: string;
    disciplineIds: string[];
}

/** Contagem de avaliações por (projeto, avaliador, status) — o relatório soma o que o escopo pedir. */
export interface EvaluationCountRow {
    projectId: string;
    evaluatorId: string;
    status: string;
    count: number;
    /** Quantas dessas foram iniciadas depois do fim da sessão do vínculo (resposta atrasada). */
    lateCount?: number;
}

/** Uma avaliação concluída do evento (válida ou descartada) — base da lista "Avaliações realizadas". */
export interface EventEvaluationRecord {
    projectId: string;
    evaluatorId: string;
    formId: string;
    round: number;
    finalGrade: number | null;
    finalPercentage: number | null;
    discarded: boolean;
    submittedAt: string | null;
}

export interface EventReportInput {
    eventName: string;
    /** `evaluation.anonymous` — os nomes dos avaliadores saem como "Avaliador N" nas listas de notas (D7.5). */
    anonymous?: boolean;
    /** Só é carregado quando o bloco `evaluations_list` foi pedido. */
    evaluationRecords?: EventEvaluationRecord[];
    status: "final" | "provisional";
    method: ConsolidationMethod;
    frozenAt: string | null;
    resultsPublishedAt: string | null;
    /** Resultado consolidado de TODOS os projetos do evento (a Fase 4b) — o escopo (disciplina) é aplicado aqui dentro. */
    items: EventResultItemDto[];
    projects: EventReportProject[];
    disciplines: DisciplineRef[];
    /** `filters.disciplineId` — restringe o relatório a essa disciplina. */
    filterDiscipline: DisciplineRef | null;
    groupBy: "project" | "discipline" | null;
    evaluationRows: EvaluationCountRow[];
    /** Nome por avaliador. Em `evaluator_participation` NÃO é anonimizado (D7.5). */
    evaluatorNames: Map<string, string | null>;
    /** Notas por formulário de cada projeto — base do bloco de atenção. */
    perFormScoresByProject: Map<string, { formId: string; score: number }[]>;
    references: Map<string, FormReference>;
    /** Projetos com ≥ 1 avaliação concluída (descartada ou não). */
    projectsWithCompletedEvaluation: Set<string>;
}

const PENDING_STATUSES = new Set(["scheduled", "available", "in_progress"]);
const NOT_DONE_STATUSES = new Set(["not_evaluated", "no_show"]);

/** Linhas de ranking do ESCOPO do relatório (todos os projetos ou só os da disciplina filtrada), já reordenadas e com posição própria. */
export const buildScopedRanking = (input: Pick<EventReportInput, "items" | "projects" | "filterDiscipline">): RankingRow[] => {
    const disciplinesByProject = new Map(input.projects.map((project) => [project.id, project.disciplineIds]));
    const filterId = input.filterDiscipline?.id ?? null;

    const base: RankingBase[] = input.items
        .filter((item) => filterId === null || (disciplinesByProject.get(item.projectId) ?? []).includes(filterId))
        .map((item) => ({
            projectId: item.projectId,
            name: item.projectName,
            finalPercentage: item.finalPercentage,
            displayScore: item.displayScore,
            displayMaxScore: item.displayMaxScore,
            evaluationsCount: item.evaluationsCount,
            revised: item.revised,
            disciplineIds: disciplinesByProject.get(item.projectId) ?? [],
        }));
    return rankRows(base);
};

export const disciplineNameMap = (disciplines: DisciplineRef[]): Map<string, string> => new Map(disciplines.map((discipline) => [discipline.id, discipline.name]));

type FormScoreInput = Pick<EventReportInput, "perFormScoresByProject" | "references">;

/** Uma coluna de nota por formulário do escopo — só quando há mais de um (com um só, a "Nota" do ranking já é a dele). */
export const formScoreColumns = (input: FormScoreInput, projectIds: Set<string>): ReportColumn[] => {
    const formIds = new Set<string>();
    for (const projectId of projectIds) for (const score of input.perFormScoresByProject.get(projectId) ?? []) formIds.add(score.formId);
    if (formIds.size < 2) return [];
    return Array.from(formIds)
        .map((formId) => ({ formId, title: input.references.get(formId)?.title?.trim() || "Formulário" }))
        .sort((a, b) => a.title.localeCompare(b.title, "pt-BR", { sensitivity: "base" }))
        .map(({ formId, title }) => ({ key: `form:${formId}`, label: `Nota · ${title}`, kind: "score" as const, align: "right" as const, weight: 1 }));
};

export const formScoreCells = (input: FormScoreInput, projectId: string): ReportRow =>
    Object.fromEntries((input.perFormScoresByProject.get(projectId) ?? []).map((score) => [`form:${score.formId}`, score.score]));

/** Tabelas do ranking: uma só, ou uma por disciplina com a posição DENTRO da disciplina (`groupBy: "discipline"`, D7.6). */
export const rankingParts = (rows: RankingRow[], input: Pick<EventReportInput, "disciplines" | "groupBy"> & FormScoreInput, names: Map<string, string>) => {
    const perForm = formScoreColumns(input, new Set(rows.map((row) => row.projectId)));
    const columns = [...RANKING_COLUMNS.slice(0, 3), ...perForm, ...RANKING_COLUMNS.slice(3)];
    const toRow = (row: RankingRow): ReportRow => ({ ...rankingTableRow(row, names), ...formScoreCells(input, row.projectId) });

    if (input.groupBy !== "discipline") {
        return [{ type: "table" as const, columns, rows: rows.map(toRow) }];
    }
    return groupByDiscipline(rows, input.disciplines).flatMap((group) => [
        { type: "heading" as const, text: group.name },
        { type: "table" as const, columns, rows: rankRows(group.items).map(toRow) },
    ]);
};

const buildSummary = (input: EventReportInput, rows: RankingRow[], scopeProjectIds: Set<string>): ReportSection => {
    const scoped = input.evaluationRows.filter((row) => scopeProjectIds.has(row.projectId));
    const sumBy = (predicate: (status: string) => boolean) => scoped.filter((row) => predicate(row.status)).reduce((total, row) => total + row.count, 0);
    const completed = sumBy((status) => status === "completed");
    const lateCompleted = scoped.filter((row) => row.status === "completed").reduce((total, row) => total + (row.lateCount ?? 0), 0);
    const pending = sumBy((status) => PENDING_STATUSES.has(status));
    const notDone = sumBy((status) => NOT_DONE_STATUSES.has(status));
    const assigned = completed + pending + notDone;
    const evaluators = new Set(scoped.map((row) => row.evaluatorId));
    const summary = summarizeScores(rows);

    const entries = [
        kv("Evento", input.eventName),
        ...(input.filterDiscipline ? [kv("Disciplina", input.filterDiscipline.name)] : []),
        kv("Situação do resultado", input.status === "final" ? "Final (evento encerrado)" : "Parcial (evento em andamento — pode mudar)"),
        ...(input.frozenAt ? [kv("Resultado congelado em", input.frozenAt, "date" as const)] : []),
        ...(input.resultsPublishedAt ? [kv("Resultados publicados em", input.resultsPublishedAt, "date" as const)] : []),
        kv("Método de consolidação", METHOD_LABEL[input.method]),
        kv("Projetos", rows.length, "integer"),
        kv("Projetos com nota", summary.graded, "integer"),
        kv("Projetos sem nota", rows.length - summary.graded, "integer"),
        kv("Avaliações concluídas", completed, "integer"),
        ...(lateCompleted > 0 ? [kv("Concluídas com atraso", lateCompleted, "integer" as const)] : []),
        kv("Avaliações pendentes", pending, "integer"),
        kv("Avaliações não realizadas", notDone, "integer"),
        kv("Avaliadores", evaluators.size, "integer"),
        kv("Conclusão das avaliações", assigned > 0 ? roundTo((completed / assigned) * 100, 1) : null, "percent"),
        kv("Nota média dos projetos", summary.averagePercent, "percent"),
        ...(summary.averageScore !== null && summary.scale !== null ? [kv(`Nota média (escala 0–${summary.scale})`, summary.averageScore, "score" as const)] : []),
        kv("Maior nota", summary.highestPercent, "percent"),
        kv("Menor nota", summary.lowestPercent, "percent"),
    ];
    return { id: "summary", title: "Informações gerais", parts: [{ type: "keyValue", entries }] };
};

export const buildEventReportSections = (input: EventReportInput, requested: string[] | undefined): ReportSection[] => {
    const rows = buildScopedRanking(input);
    const scopeProjectIds = new Set(rows.map((row) => row.projectId));
    const names = disciplineNameMap(input.disciplines);

    const builders: Record<string, BlockBuilder> = {
        project_ranking: (definition) => {
            if (rows.length === 0) return noDataSection(definition.id, definition.label, "o evento não tem projetos no escopo deste relatório.");
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    ...rankingParts(rows, input, names),
                    infoNote("Empates dividem a posição (1, 1, 3). Projetos sem nota ficam no fim e não entram no ranking."),
                ],
            };
        },

        evaluations_list: (definition) => {
            const records = (input.evaluationRecords ?? []).filter((record) => scopeProjectIds.has(record.projectId));
            if (records.length === 0) return noDataSection(definition.id, definition.label, "nenhuma avaliação concluída neste escopo.");
            const anonymous = input.anonymous === true;
            const projectNames = new Map(input.projects.map((project) => [project.id, project.name]));
            const label = makeEvaluatorLabeler(Array.from(new Set(records.map((record) => record.evaluatorId))), anonymous, input.evaluatorNames);
            const collator = (a: unknown, b: unknown) => String(a).localeCompare(String(b), "pt-BR", { sensitivity: "base", numeric: true });

            const tableRows: ReportRow[] = records
                .map((record) => ({
                    project: projectNames.get(record.projectId) ?? "Projeto removido",
                    evaluator: label(record.evaluatorId),
                    form: input.references.get(record.formId)?.title?.trim() || "Formulário",
                    round: record.round,
                    status: record.discarded ? "Descartada" : record.finalPercentage === null ? "Sem nota" : "Válida",
                    grade: record.finalGrade,
                    percent: record.finalPercentage,
                    // A hora do envio identificaria quem avaliou num evento anônimo.
                    submittedAt: anonymous ? null : record.submittedAt,
                }))
                .sort((a, b) => collator(a.project, b.project) || collator(a.evaluator, b.evaluator) || collator(a.form, b.form) || a.round - b.round);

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
                            { key: "round", label: "Rodada", kind: "integer", align: "right", weight: 0.8 },
                            { key: "status", label: "Situação", weight: 1.2 },
                            { key: "grade", label: "Nota", kind: "score", align: "right", weight: 0.8 },
                            { key: "percent", label: "Percentual", kind: "percent", align: "right", weight: 1 },
                            ...(anonymous ? [] : [{ key: "submittedAt", label: "Enviada em", kind: "date" as const, weight: 1.5 }]),
                        ],
                        rows: tableRows,
                    },
                    infoNote(`Descartadas não entram na nota do projeto.${anonymous ? " Avaliadores anônimos: os nomes não são divulgados." : ""}`),
                ],
            };
        },

        score_distribution_chart: (definition) => {
            const percentages = rows.filter((row) => row.finalPercentage !== null).map((row) => row.finalPercentage as number);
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
        },

        evaluator_participation: (definition) => {
            const byEvaluator = new Map<string, { assigned: number; completed: number; pending: number; notDone: number }>();
            for (const row of input.evaluationRows) {
                if (!scopeProjectIds.has(row.projectId)) continue;
                const entry = byEvaluator.get(row.evaluatorId) ?? { assigned: 0, completed: 0, pending: 0, notDone: 0 };
                entry.assigned += row.count;
                if (row.status === "completed") entry.completed += row.count;
                else if (PENDING_STATUSES.has(row.status)) entry.pending += row.count;
                else if (NOT_DONE_STATUSES.has(row.status)) entry.notDone += row.count;
                byEvaluator.set(row.evaluatorId, entry);
            }
            if (byEvaluator.size === 0) return noDataSection(definition.id, definition.label, "nenhuma avaliação foi atribuída neste escopo.");

            const tableRows: ReportRow[] = Array.from(byEvaluator.entries())
                .map(([evaluatorId, entry]) => ({
                    evaluator: input.evaluatorNames.get(evaluatorId)?.trim() || "Avaliador sem nome",
                    assigned: entry.assigned,
                    completed: entry.completed,
                    pending: entry.pending,
                    notDone: entry.notDone,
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
                            { key: "completed", label: "Concluídas", kind: "integer", align: "right" },
                            { key: "pending", label: "Pendentes", kind: "integer", align: "right" },
                            { key: "notDone", label: "Não realizadas", kind: "integer", align: "right" },
                            { key: "completion", label: "Conclusão", kind: "percent", align: "right" },
                        ],
                        rows: tableRows,
                    },
                    ...(input.status === "provisional" ? [infoNote("Evento em andamento: as pendentes ainda podem ser concluídas.")] : []),
                ],
            };
        },

        unevaluated_projects: (definition) => {
            const missing = rows.filter((row) => !input.projectsWithCompletedEvaluation.has(row.projectId));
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
                        rows: missing
                            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }))
                            .map((row) => ({ project: row.name, disciplines: row.disciplineIds.map((id) => names.get(id)).filter(Boolean).join(", ") || null })),
                    },
                ],
            };
        },

        discipline_breakdown: (definition) => {
            if (input.filterDiscipline) {
                return notApplicableSection(definition.id, definition.label, "o relatório já está restrito a uma disciplina.");
            }
            if (input.disciplines.length <= 1) {
                return notApplicableSection(definition.id, definition.label, input.disciplines.length === 0 ? "o evento não tem disciplinas." : "o evento tem uma única disciplina.");
            }
            const groups = groupByDiscipline(rows, input.disciplines);
            const scale = summarizeScores(rows).scale;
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
                    infoNote(
                        `Projetos em mais de uma disciplina contam em todas.${scale !== null ? ` Percentuais sobre a escala 0–${scale}.` : ""}`,
                    ),
                ],
            };
        },

        attention_flag: (definition) => {
            if (!hasAnyReference(input.references)) {
                return notApplicableSection(definition.id, definition.label, "nenhum formulário do evento define nota de referência.");
            }
            const flagged = rows.flatMap((row) =>
                findBelowReference(input.perFormScoresByProject.get(row.projectId) ?? [], input.references).map((below) => ({
                    project: row.name,
                    form: below.formTitle,
                    score: below.score,
                    reference: below.reference,
                    gap: below.gap,
                })),
            );
            if (flagged.length === 0) {
                return { id: definition.id, title: definition.label, parts: [infoNote("Nenhum projeto ficou abaixo da nota de referência dos formulários.")] };
            }
            flagged.sort((a, b) => b.gap - a.gap);
            return {
                id: definition.id,
                title: definition.label,
                parts: [
                    {
                        type: "table",
                        columns: [
                            { key: "project", label: "Projeto", weight: 3 },
                            { key: "form", label: "Formulário", weight: 2 },
                            { key: "score", label: "Nota", kind: "score", align: "right" },
                            { key: "reference", label: "Referência", kind: "score", align: "right" },
                            { key: "gap", label: "Diferença", kind: "score", align: "right" },
                        ],
                        rows: flagged,
                    },
                    infoNote("Notas e referências na escala de cada formulário."),
                ],
            };
        },
    };

    return assembleSections("event", requested, buildSummary(input, rows, scopeProjectIds), builders);
};
