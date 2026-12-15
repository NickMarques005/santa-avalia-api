/** Agregação dos relatórios de EVENTO: lê a consolidação oficial e monta a entrada dos builders do evento. */
import { Types } from "mongoose";
import { evaluatorKeyOf } from "@domains/evaluations/utils/evaluatorIdentity.helper";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import {
    getConsolidatedResultService,
    getEventResultsService,
    getProjectResultService,
} from "@domains/evaluations/services/consolidation.service";
import {
    buildRankableProjectsQuery,
    findEvaluatorNames,
    findEventForConsolidation,
    findFormsForConsolidation,
    findProjectResultsByEvent,
} from "@domains/evaluations/repositories/projectResult.repository";
import { resolveGradeMode, resolveMaxScore } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { ReportDocument } from "@domains/reports/models/report.model.types";
import { NotFoundError } from "@utils/errors";
import { ReportSection } from "../documents/reportDocument.types";
import { makeEvaluatorLabeler, mean } from "../helpers/reportStats.helper";
import { buildEventReportSections, EventEvaluationRecord, EventReportInput } from "../blocks/event/eventReport.builder";
import { buildComparativeReportSections } from "../blocks/event/comparativeReport.builder";
import { buildProjectReportSections, ProjectReportForm } from "../blocks/event/projectReport.builder";
import { EffectiveEvaluationRow, validPercentagesByProject } from "../blocks/shared/reportBlocks.shared";
import { averageSectionScores } from "../blocks/shared/sectionAverages.helper";
import type { IEvaluationTimer } from "@domains/evaluations/models/evaluation.model.types";
import { aggregateEvaluationReport, timedElapsedMs, loadCriteriaForms, loadDisciplineRefs, namesAsNullable, oid, referencesOf, wantsBlock } from "./aggregation.shared";
import { resolveOwnerAwards } from "@domains/awards/services/award.service";

type EventLike = { name?: string; settings?: { evaluation?: { anonymous?: boolean; evaluationTimerMinutes?: number | null } } } | null;
const isAnonymous = (event: unknown): boolean => (event as EventLike)?.settings?.evaluation?.anonymous === true;
/** "Tempo por avaliação" do evento (minutos); `null` = cronômetro desligado. */
const timerLimitOf = (event: unknown): number | null => (event as EventLike)?.settings?.evaluation?.evaluationTimerMinutes ?? null;



const toDisciplineRefs = (eventId: string) => loadDisciplineRefs("eventId", eventId);

const requireEventName = (report: ReportDocument, fallback?: string): string => report.eventName ?? fallback ?? "Evento";

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Evento / comparativo
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Tudo que `event` e `comparative` leem — o resultado oficial vem da consolidação, nunca de uma média própria. */
/** Avaliações válidas do evento que usaram o cronômetro — base do "Tempo de avaliação" da visão geral. */
const loadEventTimes = async (eventId: string, projects: { _id: unknown; name: string }[], limitMinutes: number | null) => {
    const projectNames = new Map(projects.map((project) => [String(project._id), project.name]));
    const rows = await EvaluationModel.find({ eventId: oid(eventId), status: "completed", discarded: { $ne: true }, timer: { $ne: null } })
        .select("projectId timer")
        .lean()
        .exec();
    return {
        limitMinutes,
        records: rows.flatMap((row) => {
            const elapsedMs = timedElapsedMs(row.timer as IEvaluationTimer | null);
            const projectName = projectNames.get(String(row.projectId));
            return elapsedMs === null || !projectName ? [] : [{ projectId: String(row.projectId), projectName, evaluatorLabel: "", formTitle: "", elapsedMs }];
        }),
    };
};

const loadEventReportInput = async (report: ReportDocument): Promise<{ input: EventReportInput; eventId: string; completedRows: EffectiveEvaluationRow[] }> => {
    const eventId = String(report.filters.eventId);
    const event = await getEventWithMembers(eventId);
    if (!event) throw new NotFoundError("Evento não encontrado.");

    // Antes de ler as linhas do cache: esta chamada recalcula o que estiver defasado (mesma tela de resultados).
    const results = await getEventResultsService(eventId);

    const [projects, disciplines, resultRows, evaluationRows, completedRows, evaluationRecords] = await Promise.all([
        ProjectModel.find(await buildRankableProjectsQuery(eventId)).select("name disciplineIds").lean().exec(),
        toDisciplineRefs(eventId),
        findProjectResultsByEvent(eventId),
        EvaluationModel.aggregate<{
            _id: { projectId: Types.ObjectId; evaluatorId: Types.ObjectId | null; external: { inviteId: Types.ObjectId } | null; status: string };
            count: number;
            lateCount: number;
        }>([
            { $match: { eventId: oid(eventId) } },
            {
                $group: {
                    // `external` separa cada avaliador externo (evaluatorId null) — ver evaluatorKeyOf.
                    _id: { projectId: "$projectId", evaluatorId: "$evaluatorId", external: { inviteId: "$external.inviteId" }, status: "$status" },
                    count: { $sum: 1 },
                    lateCount: { $sum: { $cond: [{ $eq: ["$startedLate", true] }, 1, 0] } },
                },
            },
        ]),
        report.type === "comparative"
            ? EvaluationModel.find({ eventId: oid(eventId), status: "completed" })
                  .select("projectId formAssignmentId evaluatorId external invite finalPercentage discarded")
                  .lean()
                  .exec()
            : Promise.resolve([]),
        report.type === "event" && wantsBlock(report, "evaluations_list")
            ? EvaluationModel.find({ eventId: oid(eventId), status: "completed" })
                  .select("projectId evaluatorId external invite formId finalGrade finalPercentage discarded submittedAt updatedAt")
                  .lean()
                  .exec()
            : Promise.resolve(undefined),
    ]);

    const formIds = Array.from(new Set(resultRows.flatMap((row) => row.perFormScores.map((score) => String(score.formId)))));
    const [forms, names] = await Promise.all([
        findFormsForConsolidation(Array.from(new Set([...formIds, ...(evaluationRecords ?? []).map((row) => String(row.formId))]))),
        findEvaluatorNames(Array.from(new Set(evaluationRows.map((row) => evaluatorKeyOf(row._id))))),
    ]);

    const filterId = report.filters.disciplineId ? String(report.filters.disciplineId) : null;
    const filterDiscipline = filterId ? disciplines.find((discipline) => discipline.id === filterId) ?? null : null;
    if (filterId && !filterDiscipline) throw new NotFoundError("A disciplina do filtro não pertence a este evento.");

    const input: EventReportInput = {
        awards: wantsBlock(report, "awards") ? (await resolveOwnerAwards({ type: "event", id: eventId })).items : [],
        eventName: requireEventName(report, (event as { name?: string }).name),
        anonymous: isAnonymous(event),
        evaluationRecords: evaluationRecords?.map(
            (row): EventEvaluationRecord => ({
                projectId: String(row.projectId),
                evaluatorId: evaluatorKeyOf(row),
                formId: String(row.formId),
                finalGrade: row.finalGrade ?? null,
                finalPercentage: row.finalPercentage ?? null,
                discarded: row.discarded === true,
                submittedAt: (row.submittedAt ?? row.updatedAt) ? new Date((row.submittedAt ?? row.updatedAt) as Date).toISOString() : null,
            }),
        ),
        status: results.status,
        method: results.method,
        frozenAt: results.frozenAt,
        resultsPublishedAt: results.resultsPublishedAt,
        items: results.items,
        projects: projects.map((project) => ({
            id: String(project._id),
            name: project.name,
            disciplineIds: (project.disciplineIds ?? []).map(String),
        })),
        disciplines,
        filterDiscipline,
        groupBy: report.groupBy === "discipline" ? "discipline" : report.groupBy === "project" ? "project" : null,
        evaluationRows: evaluationRows.map((row) => ({
            projectId: String(row._id.projectId),
            evaluatorId: evaluatorKeyOf(row._id),
            status: row._id.status,
            count: row.count,
            lateCount: row.lateCount,
        })),
        evaluatorNames: namesAsNullable(names),
        perFormScoresByProject: new Map(resultRows.map((row) => [String(row.projectId), row.perFormScores.map((score) => ({ formId: String(score.formId), score: score.score }))])),
        references: referencesOf(forms),
        projectsWithCompletedEvaluation: new Set(evaluationRows.filter((row) => row._id.status === "completed").map((row) => String(row._id.projectId))),
        time: wantsBlock(report, "evaluation_time") ? await loadEventTimes(eventId, projects, timerLimitOf(event)) : undefined,
    };

    return {
        input,
        eventId,
        completedRows: (completedRows as unknown as Array<Record<string, unknown>>).map((row) => ({
            id: String(row._id),
            projectId: String(row.projectId),
            formAssignmentId: String(row.formAssignmentId),
            evaluatorId: evaluatorKeyOf(row),
            finalPercentage: typeof row.finalPercentage === "number" ? row.finalPercentage : null,
            discarded: row.discarded === true,
        })),
    };
};

export const aggregateEventReport = async (report: ReportDocument): Promise<ReportSection[]> => {
    const { input } = await loadEventReportInput(report);
    return buildEventReportSections(input, report.blocks);
};

export const aggregateComparativeReport = async (report: ReportDocument): Promise<ReportSection[]> => {
    const { input, eventId, completedRows } = await loadEventReportInput(report);
    const resultRows = await findProjectResultsByEvent(eventId);
    return buildComparativeReportSections(
        {
            ...input,
            validPercentagesByProject: validPercentagesByProject(completedRows),
            outlierCountByProject: new Map(resultRows.map((row) => [String(row.projectId), row.perFormScores.reduce((total, score) => total + score.outlierEvaluationIds.length, 0)])),

            criteriaForms: wantsBlock(report, "criteria_comparison") ? await loadCriteriaForms(completedRows) : undefined,
        },
        report.blocks,
    );
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Projeto
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const aggregateProjectReport = async (report: ReportDocument): Promise<ReportSection[]> => {
    const projectId = String(report.filters.projectId);
    const project = await ProjectModel.findById(projectId).select("name groupMembers disciplineIds eventId").lean().exec();
    if (!project) throw new NotFoundError("Projeto não encontrado.");
    const eventId = String(project.eventId);

    const [eventRow, event, result, disciplines, eventResults] = await Promise.all([
        findEventForConsolidation(eventId),
        getEventWithMembers(eventId),
        getProjectResultService(eventId, projectId),
        toDisciplineRefs(eventId),
        getEventResultsService(eventId),
    ]);
    if (!eventRow || !event) throw new NotFoundError("Evento não encontrado.");
    const anonymous = isAnonymous(event);

    // Cada formulário do projeto — mesma fonte da tela de resultados.
    const consolidated = await Promise.all(
        result.perFormScores.map((score) => getConsolidatedResultService(eventId, projectId, score.formAssignmentId)),
    );

    const formIds = result.perFormScores.map((score) => score.formId);
    const [formDocs, forms] = await Promise.all([
        FormModel.find({ _id: { $in: formIds.map(oid) } }).select("title sections settings.evaluation scoring.maxScore").lean().exec(),
        findFormsForConsolidation(formIds),
    ]);
    const formById = new Map(formDocs.map((form) => [String(form._id), form]));

    // Respostas de TODAS as avaliações do resultado, numa consulta só: servem à tabela por avaliação e à média por critério.
    const evaluationIds = consolidated.flatMap((item) => item.entries.map((entry) => entry.evaluationId));
    const evaluationDocs = await EvaluationModel.find({ _id: { $in: evaluationIds.map(oid) } }).select("answers timer").lean().exec();
    const elapsedByEvaluation = new Map(evaluationDocs.map((doc) => [String(doc._id), timedElapsedMs(doc.timer as IEvaluationTimer | null)]));
    const answersByEvaluation = new Map(evaluationDocs.map((doc) => [String(doc._id), (doc.answers ?? []) as unknown as IEvaluationAnswer[]]));

    const reportForms: ProjectReportForm[] = [];
    for (const [index, score] of result.perFormScores.entries()) {
        const form = formById.get(score.formId);
        const settings = (form?.settings ?? null) as Parameters<typeof resolveGradeMode>[0];
        const gradeMode = resolveGradeMode(settings);
        const maxScore = resolveMaxScore({ settings, scoring: (form as { scoring?: { maxScore?: number | null } } | undefined)?.scoring ?? null });

        // Média por critério sobre as avaliações VÁLIDAS (mesma seleção da nota): sem descartadas, com nota.
        let sections: ProjectReportForm["sections"] = null;
        if (gradeMode === "calculated" && form) {
            const validAnswers = (consolidated[index]?.entries ?? [])
                .filter((entry) => !entry.discarded)
                .map((entry) => answersByEvaluation.get(entry.evaluationId) ?? []);
            sections = averageSectionScores((form.sections ?? []) as unknown as IFormSection[], validAnswers, maxScore);
        }

        reportForms.push({
            formId: score.formId,
            formTitle: score.formTitle,
            maxScore,
            gradeMode,
            relativeWeight: score.relativeWeight,
            score: score.score,
            percentage: score.percentage,
            evaluationsCount: score.evaluationsCount,
            discardedCount: score.discardedCount,
            consolidated: consolidated[index] ?? null,
            sections,
            formSections: ((form?.sections ?? []) as unknown as IFormSection[]),
        });
    }

    const evaluatorIds = Array.from(new Set(consolidated.flatMap((item) => item.entries.map((entry) => entry.evaluatorId))));
    const names = namesAsNullable(await findEvaluatorNames(evaluatorIds));
    const labelEvaluator = makeEvaluatorLabeler(evaluatorIds, anonymous, names);

    // Base de comparação: percentual final dos projetos com nota (mesmo universo do ranking).
    const eventProjects = await ProjectModel.find(await buildRankableProjectsQuery(eventId)).select("disciplineIds").lean().exec();
    const disciplinesByProject = new Map(eventProjects.map((item) => [String(item._id), (item.disciplineIds ?? []).map(String)]));
    const graded = eventResults.items.filter((item) => item.finalPercentage !== null);
    const projectDisciplineIds = (project.disciplineIds ?? []).map(String);

    const completedEvaluations = await EvaluationModel.countDocuments({ projectId: oid(projectId), status: "completed" }).exec();

    return buildProjectReportSections(
        {
            eventName: requireEventName(report, (event as { name?: string }).name),
            project: {
                name: project.name,
                memberNames: (project.groupMembers ?? []).map((member) => member.name).filter(Boolean),
                disciplineNames: projectDisciplineIds.map((id) => disciplines.find((discipline) => discipline.id === id)?.name).filter((name): name is string => !!name),
            },
            anonymous,
            labelEvaluator,
            result,
            awardNames: (await resolveOwnerAwards({ type: "event", id: eventId })).items
                .filter((award) => award.winners.some((winner) => winner.projectId === projectId))
                .map((award) => award.name),
            forms: reportForms,
            answersByEvaluation,
            completedEvaluations,
            outlierThresholdPoints: eventRow.outlierThresholdPoints,
            references: referencesOf(forms),
            // Só as avaliações válidas (a descartada não conta para nada no projeto).
            time: {
                limitMinutes: timerLimitOf(event),
                records: reportForms.flatMap((form) =>
                    (form.consolidated?.entries ?? []).flatMap((entry) => {
                        const elapsedMs = elapsedByEvaluation.get(entry.evaluationId) ?? null;
                        return entry.discarded || elapsedMs === null
                            ? []
                            : [{ projectId, projectName: project.name, evaluatorLabel: labelEvaluator(entry.evaluatorId), formTitle: form.formTitle?.trim() || "Formulário sem título", elapsedMs }];
                    }),
                ),
            },
            eventComparison: {
                eventAveragePercent: mean(graded.map((item) => item.finalPercentage as number)),
                eventGradedProjects: graded.length,
                disciplines: projectDisciplineIds
                    .map((id) => {
                        const discipline = disciplines.find((candidate) => candidate.id === id);
                        if (!discipline) return null;
                        const inDiscipline = graded.filter((item) => (disciplinesByProject.get(item.projectId) ?? []).includes(id));
                        return { name: discipline.name, averagePercent: mean(inDiscipline.map((item) => item.finalPercentage as number)), gradedProjects: inDiscipline.length };
                    })
                    .filter((item): item is NonNullable<typeof item> => item !== null),
            },
        },
        report.blocks,
    );
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Avaliação
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const aggregateEventEvaluationReport = (report: ReportDocument): Promise<ReportSection[]> =>
    aggregateEvaluationReport(report, async (evaluation) => {
        const [project, event] = await Promise.all([
            ProjectModel.findById(evaluation.projectId).select("name").lean().exec(),
            evaluation.eventId ? getEventWithMembers(String(evaluation.eventId)) : Promise.resolve(null),
        ]);
        return {
            context: "event",
            originName: requireEventName(report, (event as EventLike)?.name),
            anonymous: isAnonymous(event),
            projectName: project?.name ?? null,
            // Mesmo vínculo (formulário × projeto do evento).
            peersFilter: { formAssignmentId: evaluation.formAssignmentId },
            timerLimitMinutes: timerLimitOf(event),
        };
    });
