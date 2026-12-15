/**
 * Blocos dos relatórios que olham VÁRIOS projetos (notas, premiações, lista de avaliações, distribuição, participação…).
 * Não sabem se a origem é evento ou apresentação: recebem uma visão neutra (`ScopeView`) já com as linhas do escopo. O que
 * só um contexto tem (consolidação, outliers, nota de corte) fica no builder do contexto.
 */
import { ReportBlockDefinition } from "@app-types/features/report/report.types";
import { ReportColumn, ReportPart, ReportRow, ReportSection, infoNote, noDataSection, notApplicableSection } from "../../documents/reportDocument.types";
import { DisciplineRef, buildScoreHistogram, groupByDiscipline, makeEvaluatorLabeler, mean, roundTo } from "../../helpers/reportStats.helper";
import { OriginNoun, GRADE_COLUMNS, GradeRow, commonScale, sortGradeRows, gradeTableRow, summarizeScores } from "./reportBlocks.shared";
import type { AwardDto } from "@domains/awards/services/award.service";

export interface ScopeView {
    origin: OriginNoun;
    /** Projetos do ESCOPO do relatório (já filtrado pela disciplina), em ordem alfabética. */
    rows: GradeRow[];
    disciplines: DisciplineRef[];
    /** `filters.disciplineId` — restringe o relatório a essa disciplina. */
    filterDiscipline: DisciplineRef | null;
    groupBy: "project" | "discipline" | null;
    /** Nota de cada formulário por projeto (na escala exibida na tabela de notas). */
    perFormScoresByProject: Map<string, { formId: string; score: number | null }[]>;
    formTitles: Map<string, string | null>;
}

export const disciplineNameMap = (disciplines: DisciplineRef[]): Map<string, string> => new Map(disciplines.map((discipline) => [discipline.id, discipline.name]));

const formTitleOf = (view: Pick<ScopeView, "formTitles">, formId: string): string => view.formTitles.get(formId)?.trim() || "Formulário";

/** Uma coluna de nota por formulário do escopo — só quando há mais de um (com um só, a "Nota" da tabela já é a dele). */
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

/** Colunas que um contexto acrescenta à tabela de notas (ex.: "Situação" pela nota de corte), antes da "Observação". */
export interface GradeTableExtension {
    columns: ReportColumn[];
    cells: (row: GradeRow) => ReportRow;
}

/** Tabela de notas (projeto, disciplinas, nota de cada form, nota, %…), sem posição. */
const gradesTable = (view: ScopeView, extension?: GradeTableExtension) => {
    const names = disciplineNameMap(view.disciplines);
    const perForm = formScoreColumns(view, new Set(view.rows.map((row) => row.projectId)));
    const columns = [...GRADE_COLUMNS.slice(0, 2), ...perForm, ...GRADE_COLUMNS.slice(2, -1), ...(extension?.columns ?? []), ...GRADE_COLUMNS.slice(-1)];
    const toRow = (row: GradeRow): ReportRow => ({ ...gradeTableRow(row, names), ...formScoreCells(view, row.projectId), ...extension?.cells(row) });
    return { columns, toRow };
};

/** Tabelas de notas: uma só, ou uma por disciplina (`groupBy: "discipline"`). */
export const gradesParts = (view: ScopeView, extension?: GradeTableExtension): ReportPart[] => {
    const { columns, toRow } = gradesTable(view, extension);
    if (view.groupBy !== "discipline") {
        return [{ type: "table", columns, rows: view.rows.map(toRow) }];
    }
    return groupByDiscipline(view.rows, view.disciplines).flatMap((group): ReportPart[] => [
        { type: "heading", text: group.name },
        { type: "table", columns, rows: sortGradeRows(group.items).map(toRow) },
    ]);
};

export const projectGradesBlock = (definition: ReportBlockDefinition, view: ScopeView, extension?: GradeTableExtension): ReportSection => {
    if (view.rows.length === 0) return noDataSection(definition.id, definition.label, `${view.origin.the} não tem projetos no escopo deste relatório.`);
    return {
        id: definition.id,
        title: definition.label,
        parts: [...gradesParts(view, extension), infoNote("Projetos em ordem alfabética, sem posição: a premiação é que destaca projetos.")],
    };
};

/** Premiação: uma tabela por prêmio com os premiados do ESCOPO (filtro de disciplina respeitado). */
export const awardsBlock = (definition: ReportBlockDefinition, view: ScopeView, awards: AwardDto[]): ReportSection => {
    if (awards.length === 0) return noDataSection(definition.id, definition.label, `${view.origin.the} não tem premiações configuradas.`);
    const rows = new Map(view.rows.map((row) => [row.projectId, row]));
    const names = disciplineNameMap(view.disciplines);
    const scale = commonScale(view.rows);
    const criterion = (award: AwardDto): string => {
        if (award.rule.type !== "minGrade" || award.rule.minPercentage === null) return "Escolha manual";
        const limit = scale !== null ? `nota ≥ ${roundTo((award.rule.minPercentage / 100) * scale)}` : `≥ ${roundTo(award.rule.minPercentage)}%`;
        const disciplines = award.rule.disciplineIds.map((id) => names.get(id)).filter(Boolean);
        return `${limit}${disciplines.length > 0 ? ` em ${disciplines.join(", ")}` : ""}`;
    };
    const parts: ReportPart[] = awards.flatMap((award): ReportPart[] => {
        const winners = award.winners.filter((winner) => rows.has(winner.projectId));
        return [
            { type: "heading", text: award.name },
            ...(award.description ? [infoNote(award.description)] : []),
            winners.length === 0
                ? infoNote("Nenhum projeto premiado neste escopo.")
                : {
                      type: "table",
                      columns: [
                          { key: "project", label: "Projeto", weight: 3 },
                          { key: "disciplines", label: "Disciplinas", weight: 2 },
                          { key: "score", label: "Nota", kind: "score", align: "right", weight: 0.8 },
                          { key: "source", label: "Entrou por", weight: 1.6 },
                      ],
                      rows: winners.map((winner) => {
                          const row = rows.get(winner.projectId)!;
                          return {
                              project: row.name,
                              disciplines: row.disciplineIds.map((id) => names.get(id)).filter(Boolean).join(", ") || null,
                              score: row.displayScore,
                              source: winner.source === "manual" ? "Escolha manual" : criterion(award),
                          };
                      }),
                  },
        ];
    });
    return { id: definition.id, title: definition.label, parts };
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
    /** Avaliadores saem como "Avaliador N" e sem a hora do envio. */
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
    /** Nome por avaliador. NÃO é anonimizado aqui. */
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


/** Aproveitamento médio por critério (seção) de UM formulário, projeto a projeto — base da "Comparação por critério". */
export interface CriteriaForm {
    formId: string;
    formTitle: string | null;
    /** Critérios na ordem do formulário. */
    criteria: { id: string; title: string }[];
    /** projeto → critério → aproveitamento médio (%) entre as avaliações válidas. */
    percentByProject: Map<string, Map<string, number>>;
}

export const criteriaComparisonBlock = (definition: ReportBlockDefinition, rows: GradeRow[], criteriaForms: CriteriaForm[]): ReportSection => {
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
                { key: "project", label: "Projeto", weight: 3 },
                ...form.criteria.map((criterion) => ({ key: criterion.id, label: criterion.title, kind: "percent" as const, align: "right" as const, weight: 1.2 })),
            ],
            rows: [...projectRows.map((row) => ({ project: row.name, ...cells(row.projectId) })), { project: "Média dos projetos", ...averages }],
            totalRows: [projectRows.length],
        });
    }
    if (parts.length === 0) return noDataSection(definition.id, definition.label, "nenhum projeto do escopo tem avaliações com critérios.");
    parts.push(infoNote("Aproveitamento médio de cada critério (seção) entre as avaliações válidas do projeto, em % dos pontos possíveis."));
    return { id: definition.id, title: definition.label, parts };
};
