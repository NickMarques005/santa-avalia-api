/**
 * Agregação dos relatórios de APRESENTAÇÃO. Toda nota/posição vem de `loadPresentationResults` (a mesma função da aba
 * Resultados e da planilha rápida) — aqui só se traduz para as entradas dos builders.
 */
import { evaluatorKeyOf } from "@domains/evaluations/utils/evaluatorIdentity.helper";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { resolveGradeMode, resolveMaxScore } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentationProject.model";
import { loadPresentationResults } from "@domains/presentations/services/presentationResults.service";
import { gradeScaleOf } from "@domains/presentations/helpers/presentationFormGrades.helper";
import { formWeightsOf } from "@domains/presentations/helpers/presentationResults.helper";
import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { ReportDocument } from "@domains/reports/models/report.model.types";
import { NotFoundError } from "@utils/errors";
import { ReportSection } from "../documents/reportDocument.types";
import { makeEvaluatorLabeler, mean } from "../helpers/reportStats.helper";
import { ORIGIN_NOUN } from "../blocks/shared/reportBlocks.shared";
import { EvaluationCountRow, ScopeEvaluationRecord } from "../blocks/shared/projectsScope.blocks";
import { ProjectFormView } from "../blocks/shared/projectForms.blocks";
import { averageSectionScores } from "../blocks/shared/sectionAverages.helper";
import { PresentationProjectResult, PresentationScale, gradeToPercent } from "../blocks/presentation/presentationBlocks.shared";
import { buildPresentationReportSections } from "../blocks/presentation/presentationReport.builder";
import { buildPresentationProjectReportSections } from "../blocks/presentation/presentationProjectReport.builder";
import type { IEvaluationTimer } from "@domains/evaluations/models/evaluation.model.types";
import type { IPresentationSettings } from "@domains/presentations/models/presentation.model.types";
import { TimedEvaluation } from "../blocks/shared/evaluationTime.blocks";
import { aggregateEvaluationReport, loadCriteriaForms, loadDisciplineRefs, oid, timedElapsedMs, wantsBlock } from "./aggregation.shared";
import { resolveOwnerAwards } from "@domains/awards/services/award.service";



type ResultsBundle = Awaited<ReturnType<typeof loadPresentationResults>>;

/** "Tempo por projeto" da apresentação (minutos); `null` = cronômetro desligado. */
const timerLimitOf = (settings: IPresentationSettings | null | undefined): number | null => settings?.evaluation?.projectTimerMinutes ?? null;

/** Resultado oficial + escala da apresentação, na forma neutra dos builders. */
const loadPresentationBase = async (presentationId: string) => {
    const doc = await PresentationModel.findById(presentationId).lean().exec();
    if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");
    const results = await loadPresentationResults(presentationId, doc.settings);
    const { maxGrade, passingGrade } = gradeScaleOf(doc.settings);
    const scale: PresentationScale = { maxGrade, passingGrade, weights: formWeightsOf(doc.settings) };

    const disciplinesByProject = new Map(results.projectDocs.map((project) => [String(project._id), (project.disciplineIds ?? []).map(String)]));
    const projects: PresentationProjectResult[] = results.projects.map((project) => ({
        projectId: project.projectId,
        name: project.name,
        grade: project.grade,

        submittedCount: project.submittedCount,
        totalCount: project.totalCount,
        forms: project.forms.map((form) => ({ formId: form.formId, title: form.title, grade: form.grade, submittedCount: form.submittedCount, totalCount: form.totalCount })),
        disciplineIds: disciplinesByProject.get(project.projectId) ?? [],
    }));
    return { doc, results, scale, projects };
};

const evaluatorNamesOf = (results: ResultsBundle): Map<string, string | null> =>
    new Map(results.evaluations.map((row) => [row.evaluatorId, row.evaluatorName]));

/** Vínculo aberto = o formulário do projeto sem designação, ou pego pelo próprio avaliador (`claimed`). */
const openPairsOf = (results: ResultsBundle): Set<string> =>
    new Set(
        results.projectDocs.flatMap((project) =>
            (project.formIds ?? []).map(String).flatMap((formId) => {
                const entry = (project.formEvaluators ?? []).find((candidate) => String(candidate.formId) === formId);
                return !entry || entry.claimed ? [`${String(project._id)}:${formId}`] : [];
            }),
        ),
    );

/** Avaliações enviadas que usaram o cronômetro (a visão geral não mostra quem avaliou). */
const loadPresentationTimes = async (presentationId: string, projectNames: Map<string, string>): Promise<TimedEvaluation[]> => {
    const rows = await EvaluationModel.find({ presentationId: oid(presentationId), status: "completed", discarded: { $ne: true }, timer: { $ne: null } })
        .select("projectId timer")
        .lean()
        .exec();
    return rows.flatMap((row) => {
        const elapsedMs = timedElapsedMs(row.timer as IEvaluationTimer | null);
        const projectName = projectNames.get(String(row.projectId));
        return elapsedMs === null || !projectName ? [] : [{ projectId: String(row.projectId), projectName, evaluatorLabel: "", formTitle: "", elapsedMs }];
    });
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Geral
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const aggregatePresentationReport = async (report: ReportDocument): Promise<ReportSection[]> => {
    const presentationId = String(report.filters.presentationId);
    const [{ doc, results, scale, projects }, disciplines] = await Promise.all([
        loadPresentationBase(presentationId),
        loadDisciplineRefs("presentationId", presentationId),
    ]);

    const filterId = report.filters.disciplineId ? String(report.filters.disciplineId) : null;
    const filterDiscipline = filterId ? (disciplines.find((discipline) => discipline.id === filterId) ?? null) : null;
    if (filterId && !filterDiscipline) throw new NotFoundError("A disciplina do filtro não pertence a esta apresentação.");

    const completed = results.evaluations.filter((row) => row.status === "completed");
    const evaluationRecords: ScopeEvaluationRecord[] = completed.map((row) => ({
        projectId: row.projectId,
        evaluatorId: row.evaluatorId,
        formId: row.formId,
        finalGrade: row.grade,
        finalPercentage: gradeToPercent(row.grade, scale),
        discarded: false,
        submittedAt: row.submittedAt,
    }));

    const openPairs = openPairsOf(results);
    const counts = new Map<string, EvaluationCountRow>();
    for (const row of results.evaluations) {
        const open = openPairs.has(`${row.projectId}:${row.formId}`);
        const key = `${row.projectId}|${row.evaluatorId}|${row.status}|${open}`;
        const entry = counts.get(key) ?? { projectId: row.projectId, evaluatorId: row.evaluatorId, status: row.status, count: 0, open };
        entry.count += 1;
        counts.set(key, entry);
    }

    return buildPresentationReportSections(
        {
            presentationName: report.presentationName ?? doc.name,
            finishedAt: doc.finishedAt ? new Date(doc.finishedAt).toISOString() : null,
            scale,
            projects,
            disciplines,
            filterDiscipline,
            groupBy: report.groupBy === "discipline" ? "discipline" : report.groupBy === "project" ? "project" : null,
            evaluationRecords,
            evaluationRows: Array.from(counts.values()),
            evaluatorNames: evaluatorNamesOf(results),
            awards: wantsBlock(report, "awards") ? (await resolveOwnerAwards({ type: "presentation", id: presentationId })).items : [],
            time: wantsBlock(report, "evaluation_time")
                ? {
                      limitMinutes: timerLimitOf(doc.settings),
                      records: await loadPresentationTimes(presentationId, new Map(projects.map((project) => [project.projectId, project.name]))),
                  }
                : undefined,
            criteriaForms: wantsBlock(report, "criteria_comparison")
                ? await loadCriteriaForms(
                      completed.map((row) => ({
                          id: row.id,
                          projectId: row.projectId,
                          formAssignmentId: "",
                          evaluatorId: row.evaluatorId,
                          finalPercentage: gradeToPercent(row.grade, scale),
                          discarded: false,
                      })),
                  )
                : undefined,
        },
        report.blocks,
    );
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Projeto
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const aggregatePresentationProjectReport = async (report: ReportDocument): Promise<ReportSection[]> => {
    const projectId = String(report.filters.projectId);
    const projectDoc = await PresentationProjectModel.findById(projectId).select("presentationId groupMembers disciplineIds").lean().exec();
    if (!projectDoc) throw new NotFoundError("Projeto não encontrado.");
    const presentationId = String(projectDoc.presentationId);

    const [{ doc, results, scale, projects }, disciplines, evaluations] = await Promise.all([
        loadPresentationBase(presentationId),
        loadDisciplineRefs("presentationId", presentationId),
        EvaluationModel.find({ presentationId: oid(presentationId), projectId: oid(projectId), status: "completed", discarded: { $ne: true } })
            .select("formId evaluatorId external invite finalGrade finalPercentage generalFeedback submittedAt updatedAt answers timer")
            .lean()
            .exec(),
    ]);
    const project = projects.find((candidate) => candidate.projectId === projectId);
    if (!project) throw new NotFoundError("Projeto não encontrado nesta apresentação.");

    const formDocs = await FormModel.find({ _id: { $in: project.forms.map((form) => oid(form.formId)) } })
        .select("title sections settings.evaluation scoring.maxScore")
        .lean()
        .exec();
    const formById = new Map(formDocs.map((form) => [String(form._id), form]));

    // Só avaliações COM nota entram nas tabelas por avaliador (as de coleta não têm o que mostrar).
    const graded = evaluations.filter((evaluation) => typeof evaluation.finalGrade === "number" && typeof evaluation.finalPercentage === "number");
    const forms: ProjectFormView[] = project.forms.flatMap((result) => {
        const rows = graded.filter((evaluation) => String(evaluation.formId) === result.formId);
        if (rows.length === 0) return [];
        const form = formById.get(result.formId);
        const settings = (form?.settings ?? null) as Parameters<typeof resolveGradeMode>[0];
        const gradeMode = resolveGradeMode(settings);
        const maxScore = resolveMaxScore({ settings, scoring: (form as { scoring?: { maxScore?: number | null } } | undefined)?.scoring ?? null });
        const formSections = (form?.sections ?? []) as unknown as IFormSection[];
        const grades = rows.map((row) => row.finalGrade as number);
        return [
            {
                formId: result.formId,
                formTitle: result.title,
                maxScore,
                gradeMode,
                entries: rows.map((row) => ({
                    evaluationId: String(row._id),
                    evaluatorId: evaluatorKeyOf(row),
                    grade: row.finalGrade as number,
                    percentage: row.finalPercentage as number,
                    weight: 1,
                    outlier: false,
                    discarded: false,
                    generalFeedback: row.generalFeedback?.trim() ? row.generalFeedback : null,
                    submittedAt: (row.submittedAt ?? row.updatedAt) ? new Date((row.submittedAt ?? row.updatedAt) as Date).toISOString() : null,
                })),
                average: { grade: mean(grades) as number, percentage: mean(rows.map((row) => row.finalPercentage as number)), considered: rows.length },
                weighted: false,
                percentage: gradeToPercent(result.grade, scale),
                sections:
                    gradeMode === "calculated" ? averageSectionScores(formSections, rows.map((row) => (row.answers ?? []) as unknown as IEvaluationAnswer[]), maxScore) : null,
                formSections,
            },
        ];
    });

    const names = evaluatorNamesOf(results);
    const evaluatorIds = Array.from(new Set(forms.flatMap((form) => form.entries.map((entry) => entry.evaluatorId))));
    const disciplineIds = project.disciplineIds;

    // Base de comparação: percentual dos projetos com nota (mesmo universo do ranking).
    const gradedProjects = projects.filter((candidate) => candidate.grade !== null);
    const averagePercent = (items: PresentationProjectResult[]) => mean(items.map((item) => gradeToPercent(item.grade, scale) as number));

    return buildPresentationProjectReportSections(
        {
            presentationName: report.presentationName ?? doc.name,
            scale,
            project,
            memberNames: (projectDoc.groupMembers ?? []).map((member) => member.name).filter(Boolean),
            disciplineNames: disciplineIds.map((id) => disciplines.find((discipline) => discipline.id === id)?.name).filter((name): name is string => !!name),
            awardNames: (await resolveOwnerAwards({ type: "presentation", id: presentationId })).items
                .filter((award) => award.winners.some((winner) => winner.projectId === project.projectId))
                .map((award) => award.name),
            forms: {
                forms,
                anonymous: false,
                labelEvaluator: makeEvaluatorLabeler(evaluatorIds, false, names),
                answersByEvaluation: new Map(graded.map((row) => [String(row._id), (row.answers ?? []) as unknown as IEvaluationAnswer[]])),
                completedEvaluations: evaluations.length,
            },
            time: {
                limitMinutes: timerLimitOf(doc.settings),
                records: evaluations.flatMap((row) => {
                    const elapsedMs = timedElapsedMs(row.timer as IEvaluationTimer | null);
                    if (elapsedMs === null) return [];
                    const formTitle = project.forms.find((form) => form.formId === String(row.formId))?.title ?? "Formulário";
                    return [{ projectId, projectName: project.name, evaluatorLabel: names.get(evaluatorKeyOf(row)) ?? "Avaliador", formTitle, elapsedMs }];
                }),
            },
            averages: [
                { reference: ORIGIN_NOUN.presentation.whole, averagePercent: averagePercent(gradedProjects), gradedProjects: gradedProjects.length },
                ...disciplineIds.flatMap((id) => {
                    const discipline = disciplines.find((candidate) => candidate.id === id);
                    if (!discipline) return [];
                    const inDiscipline = gradedProjects.filter((candidate) => candidate.disciplineIds.includes(id));
                    return [{ reference: `Disciplina: ${discipline.name}`, averagePercent: averagePercent(inDiscipline), gradedProjects: inDiscipline.length }];
                }),
            ],
        },
        report.blocks,
    );
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Avaliação
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const aggregatePresentationEvaluationReport = (report: ReportDocument): Promise<ReportSection[]> =>
    aggregateEvaluationReport(report, async (evaluation) => {
        const [project, presentation] = await Promise.all([
            PresentationProjectModel.findById(evaluation.projectId).select("name").lean().exec(),
            PresentationModel.findById(evaluation.presentationId).select("name settings.evaluation").lean().exec(),
        ]);
        return {
            context: "presentation",
            originName: report.presentationName ?? presentation?.name ?? "Apresentação",
            // A apresentação não tem anonimato.
            anonymous: false,
            projectName: project?.name ?? null,
            // Mesmo projeto × formulário na apresentação.
            peersFilter: { presentationId: evaluation.presentationId, projectId: evaluation.projectId, formId: evaluation.formId },
            timerLimitMinutes: timerLimitOf(presentation?.settings),
        };
    });
