import type { EventResultItemDto } from "@domains/evaluations/dtos/consolidation.dto";
import type { AwardDto } from "@domains/awards/services/award.service";
import type { ConsolidationMethod } from "@domains/evaluations/utils/consolidation/consolidation.helper";
import { getReportBlockCatalog } from "../../constants/reportCatalog.constants";
import { ReportSection, infoNote, notApplicableSection } from "../../documents/reportDocument.types";
import { DisciplineRef, FormReference, findBelowReference, hasAnyReference, roundTo } from "../../helpers/reportStats.helper";
import { BlockBuilder, METHOD_LABEL, ORIGIN_NOUN, GradeRowBase, GradeRow, assembleSections, kv, sortGradeRows, summarizeScores } from "../shared/reportBlocks.shared";
import {
    EvaluationCountRow,
    NOT_DONE_STATUSES,
    PENDING_STATUSES,
    ScopeEvaluationRecord,
    ScopeView,
    disciplineBreakdownBlock,
    evaluationsListBlock,
    evaluatorParticipationBlock,
    projectGradesBlock,
    awardsBlock,
    scoreDistributionBlock,
    unevaluatedProjectsBlock,
} from "../shared/projectsScope.blocks";
import { EvaluationTimeData, NO_EVALUATION_TIME, overviewEvaluationTimeBlock } from "../shared/evaluationTime.blocks";


export type { EvaluationCountRow };

export interface EventReportProject {
    id: string;
    name: string;
    disciplineIds: string[];
}

/** Uma avaliação concluída do evento (válida ou descartada) — base da lista "Avaliações realizadas". */
export type EventEvaluationRecord = ScopeEvaluationRecord;

export interface EventReportInput {
    eventName: string;
    /** `evaluation.anonymous` — os nomes dos avaliadores saem como "Avaliador N" nas listas de notas. */
    anonymous?: boolean;
    /** Só é carregado quando o bloco `evaluations_list` foi pedido. */
    evaluationRecords?: EventEvaluationRecord[];
    status: "final" | "provisional";
    method: ConsolidationMethod;
    frozenAt: string | null;
    resultsPublishedAt: string | null;
    /** Resultado consolidado de TODOS os projetos do evento — o escopo (disciplina) é aplicado aqui dentro. */
    items: EventResultItemDto[];
    projects: EventReportProject[];
    disciplines: DisciplineRef[];
    /** `filters.disciplineId` — restringe o relatório a essa disciplina. */
    filterDiscipline: DisciplineRef | null;
    groupBy: "project" | "discipline" | null;
    evaluationRows: EvaluationCountRow[];
    /** Nome por avaliador. Em `evaluator_participation` NÃO é anonimizado. */
    evaluatorNames: Map<string, string | null>;
    /** Notas por formulário de cada projeto — base do bloco de atenção. */
    perFormScoresByProject: Map<string, { formId: string; score: number }[]>;
    references: Map<string, FormReference>;
    /** Projetos com ≥ 1 avaliação concluída (descartada ou não). */
    projectsWithCompletedEvaluation: Set<string>;
    /** Só é carregado quando o bloco `evaluation_time` foi pedido. */
    time?: EvaluationTimeData;
    /** Premiações do evento com os vencedores resolvidos. */
    awards: AwardDto[];
}

/** Linhas do ESCOPO do relatório (todos os projetos ou só os da disciplina filtrada), em ordem alfabética. */
export const buildScopedRows = (input: Pick<EventReportInput, "items" | "projects" | "filterDiscipline">): GradeRow[] => {
    const disciplinesByProject = new Map(input.projects.map((project) => [project.id, project.disciplineIds]));
    const filterId = input.filterDiscipline?.id ?? null;

    const base: GradeRowBase[] = input.items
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
    return sortGradeRows(base);
};

/** Visão neutra que os blocos compartilhados leem — o evento traduz o resultado consolidado para ela. */
export const toEventScopeView = (input: EventReportInput, rows: GradeRow[]): ScopeView => ({
    origin: ORIGIN_NOUN.event,
    rows,
    disciplines: input.disciplines,
    filterDiscipline: input.filterDiscipline,
    groupBy: input.groupBy,
    perFormScoresByProject: input.perFormScoresByProject,
    formTitles: new Map(Array.from(input.references, ([formId, reference]) => [formId, reference.title])),
});

const buildSummary = (input: EventReportInput, rows: GradeRow[], scopeProjectIds: Set<string>): ReportSection => {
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
    const rows = buildScopedRows(input);
    const scopeProjectIds = new Set(rows.map((row) => row.projectId));
    const view = toEventScopeView(input, rows);

    const builders: Record<string, BlockBuilder> = {
        project_grades: (definition) => projectGradesBlock(definition, view),
        awards: (definition) => awardsBlock(definition, view, input.awards),
        evaluations_list: (definition) =>
            evaluationsListBlock(definition, view, {
                records: input.evaluationRecords ?? [],
                projectNames: new Map(input.projects.map((project) => [project.id, project.name])),
                evaluatorNames: input.evaluatorNames,
                anonymous: input.anonymous === true,
            }),
        score_distribution_chart: (definition) => scoreDistributionBlock(definition, view),
        evaluator_participation: (definition) =>
            evaluatorParticipationBlock(definition, view, { evaluationRows: input.evaluationRows, evaluatorNames: input.evaluatorNames, inProgress: input.status === "provisional" }),
        evaluation_time: (definition) => overviewEvaluationTimeBlock(definition, input.time ?? NO_EVALUATION_TIME, scopeProjectIds),
        unevaluated_projects: (definition) => unevaluatedProjectsBlock(definition, view, input.projectsWithCompletedEvaluation),
        discipline_breakdown: (definition) => disciplineBreakdownBlock(definition, view),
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

    return assembleSections(getReportBlockCatalog("event", "event"), requested, buildSummary(input, rows, scopeProjectIds), builders);
};
