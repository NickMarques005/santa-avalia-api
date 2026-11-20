/**
 * Peças dos relatórios de APRESENTAÇÃO. Toda nota, posição e situação vem do resultado oficial
 * (`loadPresentationResults` → `computePresentationResults`) e das regras puras do domínio de apresentações — o
 * relatório nunca recalcula, só apresenta (paridade com a aba Resultados e a planilha rápida).
 */
import { formNoteOf, formSharesOf, situationOf } from "@domains/presentations/helpers/presentationResults.helper";
import { ReportColumn, ReportRow } from "../../documents/reportDocument.types";
import { roundTo } from "../../helpers/reportStats.helper";
import { RankingBase, RankingRow, rankRows } from "../shared/reportBlocks.shared";
import { RankingExtension } from "../shared/projectsScope.blocks";

export interface PresentationScale {
    /** Escala das notas (0–maxGrade). */
    maxGrade: number;
    /** Nota de corte; `null` = sem corte (não há situação Aprovado/Reprovado). */
    passingGrade: number | null;
    /** Peso de cada formulário; `null` = média simples. */
    weights: Map<string, number> | null;
}

export interface PresentationFormResult {
    formId: string;
    title: string;
    /** 0–maxGrade; `null` = sem nota. */
    grade: number | null;
    submittedCount: number;
    totalCount: number;
}

/** Um projeto no resultado oficial da apresentação. */
export interface PresentationProjectResult {
    projectId: string;
    name: string;
    grade: number | null;
    /** 1 = melhor; `null` = sem nota (fora do ranking). */
    position: number | null;
    submittedCount: number;
    totalCount: number;
    forms: PresentationFormResult[];
    disciplineIds: string[];
}

export const scaleSuffix = (scale: Pick<PresentationScale, "maxGrade">): string => `(0–${scale.maxGrade})`;

export const gradeToPercent = (grade: number | null, scale: Pick<PresentationScale, "maxGrade">): number | null =>
    grade === null ? null : roundTo((grade * 100) / scale.maxGrade);

export const calculationLabel = (scale: Pick<PresentationScale, "weights">): string =>
    scale.weights ? "Média ponderada pelos pesos dos formulários" : "Média simples dos formulários";

/**
 * Linhas de ranking na visão neutra dos blocos. Sem filtro, a posição é a OFICIAL; com filtro de disciplina, a posição
 * é dentro do escopo (mesma regra do evento), recalculada sobre as mesmas notas.
 */
export const toRankingRows = (projects: PresentationProjectResult[], scale: PresentationScale, filterDisciplineId: string | null): RankingRow[] => {
    const scoped = filterDisciplineId ? projects.filter((project) => project.disciplineIds.includes(filterDisciplineId)) : projects;
    const base = (project: PresentationProjectResult): RankingBase => ({
        projectId: project.projectId,
        name: project.name,
        finalPercentage: gradeToPercent(project.grade, scale),
        displayScore: project.grade,
        displayMaxScore: scale.maxGrade,
        evaluationsCount: project.submittedCount,
        revised: false,
        disciplineIds: project.disciplineIds,
    });
    if (filterDisciplineId) return rankRows(scoped.map(base));
    return scoped.map((project) => ({
        ...base(project),
        rank: project.position,
        tied: project.position !== null && scoped.filter((other) => other.position === project.position).length > 1,
    }));
};

/** Coluna "Situação" no ranking — só quando a apresentação tem nota de corte. */
export const situationExtension = (scale: PresentationScale): RankingExtension | undefined =>
    scale.passingGrade === null
        ? undefined
        : {
              columns: [{ key: "situation", label: `Situação (corte ${scale.passingGrade})`, weight: 1.2 }],
              cells: (row) => ({ situation: situationOf(row.displayScore, scale.passingGrade) }),
          };

/** "Notas por formulário" — mesmas colunas da aba da planilha rápida. */
export const formGradeColumns = (scale: PresentationScale, withProject: boolean): ReportColumn[] => [
    ...(withProject
        ? [
              { key: "position", label: "Posição", kind: "integer" as const, align: "center" as const, weight: 0.7 },
              { key: "project", label: "Projeto", weight: 2.5 },
          ]
        : []),
    { key: "form", label: "Formulário", weight: 2.5 },
    { key: "submitted", label: "Avaliações enviadas", weight: 1.1 },
    { key: "grade", label: `Nota ${scaleSuffix(scale)}`, kind: "score", align: "right" },
    ...(scale.weights ? [{ key: "weight", label: "Peso definido", kind: "score" as const, align: "right" as const }] : []),
    { key: "share", label: "Participação na nota", kind: "percent", align: "right" },
    { key: "points", label: `Pontos na nota final ${scaleSuffix(scale)}`, kind: "score", align: "right" },
    { key: "note", label: "Observação", weight: 2.2 },
];

export const formGradeRows = (project: PresentationProjectResult, scale: PresentationScale, withProject: boolean): ReportRow[] => {
    const { shares } = formSharesOf(project.forms, scale.weights);
    return project.forms.map((form) => {
        const share = shares.get(form.formId);
        return {
            ...(withProject ? { position: project.position, project: project.name } : {}),
            form: form.title,
            submitted: `${form.submittedCount} de ${form.totalCount}`,
            grade: form.grade,
            ...(scale.weights ? { weight: scale.weights.get(form.formId) ?? 0 } : {}),
            share: share === undefined ? null : roundTo(share * 100, 1),
            points: share === undefined || form.grade === null ? null : roundTo(form.grade * share),
            note: formNoteOf(form, scale.weights) || null,
        };
    });
};
