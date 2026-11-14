import { Types } from "mongoose";
import { evaluatorKeyOf } from "@domains/evaluations/utils/evaluatorIdentity.helper";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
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
import type { IFormSection } from "@app-types/models/form.model.types";
import type { IEvaluationAnswer } from "@app-types/models/evaluation.model.types";
import { ReportDocument } from "@app-types/models/report.model.types";
import { NotFoundError } from "@utils/errors";
import { ReportContent } from "../documents/reportDocument.types";
import {
    DisciplineRef,
    FormReference,
    makeEvaluatorLabeler,
    mean,
    resolveFormReference,
} from "../helpers/reportStats.helper";
import { buildEventReportSections, EventEvaluationRecord, EventReportInput } from "../blocks/eventReport.builder";
import { buildComparativeReportSections, ComparativeCriteriaForm } from "../blocks/comparativeReport.builder";
import { buildProjectReportSections, ProjectReportForm } from "../blocks/projectReport.builder";
import { buildEvaluationReportSections } from "../blocks/evaluationReport.builder";
import { EffectiveEvaluationRow, readBlockParam, validEvaluationsByProject, validPercentagesByProject } from "../blocks/reportBlocks.shared";
import { averageSectionScores } from "../blocks/sectionAverages.helper";

const oid = (id: unknown) => new Types.ObjectId(String(id));

const REPORT_TYPE_SUBTITLE: Record<ReportDocument["type"], string> = {
    evaluation: "Relatório de avaliação",
    project: "Relatório de projeto",
    event: "Relatório do evento",
    comparative: "Relatório comparativo",
};

const TOP_N_PARAM = "top_n_highlight";
const TOP_N_DEFAULT = 5;

const toDisciplineRefs = async (eventId: string): Promise<DisciplineRef[]> => {
    const disciplines = await DisciplineModel.find({ eventId, isDeleted: false }).select("name").lean().exec();
    return disciplines
        .map((discipline) => ({ id: String(discipline._id), name: String(discipline.name) }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
};

const namesAsNullable = (names: Map<string, string>): Map<string, string | null> => new Map(Array.from(names.entries()).map(([id, name]) => [id, name ?? null]));

const referencesOf = (forms: { _id: Types.ObjectId; title?: string; settings?: unknown }[]): Map<string, FormReference> =>
    new Map(forms.map((form) => [String(form._id), resolveFormReference(form)]));

/** `report.blocks` ausente = relatório antigo, que leva todos os blocos. */
const wantsBlock = (report: ReportDocument, id: string): boolean => report.blocks === undefined || report.blocks === null || report.blocks.includes(id);

const requireEventName = (report: ReportDocument, fallback?: string): string => report.eventName ?? fallback ?? "Evento";

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Evento / comparativo
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Tudo que `event` e `comparative` leem — o resultado oficial vem da consolidação (D7.1), nunca de uma média própria. */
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
        eventName: requireEventName(report, (event as { name?: string }).name),
        anonymous: (event as { settings?: { evaluation?: { anonymous?: boolean } } }).settings?.evaluation?.anonymous === true,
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

const aggregateEventReport = async (report: ReportDocument): Promise<ReportContent["sections"]> => {
    const { input } = await loadEventReportInput(report);
    return buildEventReportSections(input, report.blocks);
};

/**
 * Aproveitamento médio por critério (seção) de cada projeto, por formulário — sobre as mesmas avaliações que entram na
 * nota. Só formulários com nota calculada têm critérios; o resto fica de fora.
 */
const loadCriteriaForms = async (completedRows: EffectiveEvaluationRow[]): Promise<ComparativeCriteriaForm[]> => {
    const valid = Array.from(validEvaluationsByProject(completedRows).values()).flat();
    if (valid.length === 0) return [];

    const docs = await EvaluationModel.find({ _id: { $in: valid.map((row) => oid(row.id)) } }).select("projectId formId answers").lean().exec();
    const formIds = Array.from(new Set(docs.map((doc) => String(doc.formId))));
    const formDocs = await FormModel.find({ _id: { $in: formIds.map(oid) } }).select("title sections settings.evaluation scoring.maxScore").lean().exec();

    const result: ComparativeCriteriaForm[] = [];
    for (const form of formDocs) {
        const settings = (form.settings ?? null) as Parameters<typeof resolveGradeMode>[0];
        if (resolveGradeMode(settings) !== "calculated") continue;
        const maxScore = resolveMaxScore({ settings, scoring: (form as { scoring?: { maxScore?: number | null } }).scoring ?? null });
        const sections = (form.sections ?? []) as unknown as IFormSection[];

        const answersByProject = new Map<string, IEvaluationAnswer[][]>();
        for (const doc of docs.filter((candidate) => String(candidate.formId) === String(form._id))) {
            const list = answersByProject.get(String(doc.projectId)) ?? [];
            list.push((doc.answers ?? []) as unknown as IEvaluationAnswer[]);
            answersByProject.set(String(doc.projectId), list);
        }

        const percentByProject = new Map<string, Map<string, number>>();
        const titles = new Map<string, string>();
        for (const [projectId, answers] of answersByProject) {
            const averages = averageSectionScores(sections, answers, maxScore);
            if (averages.length === 0) continue;
            percentByProject.set(projectId, new Map(averages.map((average) => [average.sectionId, average.percentAverage])));
            for (const average of averages) titles.set(average.sectionId, average.title);
        }

        const order = new Map(sections.map((section) => [section.id, section.order]));
        result.push({
            formId: String(form._id),
            formTitle: form.title ?? null,
            criteria: Array.from(titles, ([id, title]) => ({ id, title })).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)),
            percentByProject,
        });
    }
    return result.sort((a, b) => String(a.formTitle).localeCompare(String(b.formTitle), "pt-BR", { sensitivity: "base" }));
};

const aggregateComparativeReport = async (report: ReportDocument): Promise<ReportContent["sections"]> => {
    const { input, eventId, completedRows } = await loadEventReportInput(report);
    const resultRows = await findProjectResultsByEvent(eventId);
    return buildComparativeReportSections(
        {
            ...input,
            validPercentagesByProject: validPercentagesByProject(completedRows),
            outlierCountByProject: new Map(resultRows.map((row) => [String(row.projectId), row.perFormScores.reduce((total, score) => total + score.outlierEvaluationIds.length, 0)])),
            topN: readBlockParam(report.blockParams, TOP_N_PARAM) ?? TOP_N_DEFAULT,
            criteriaForms: wantsBlock(report, "criteria_comparison") ? await loadCriteriaForms(completedRows) : undefined,
        },
        report.blocks,
    );
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Projeto
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const aggregateProjectReport = async (report: ReportDocument): Promise<ReportContent["sections"]> => {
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
    const anonymous = (event as { settings?: { evaluation?: { anonymous?: boolean } } }).settings?.evaluation?.anonymous === true;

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
    const evaluationDocs = await EvaluationModel.find({ _id: { $in: evaluationIds.map(oid) } }).select("answers").lean().exec();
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
            forms: reportForms,
            answersByEvaluation,
            completedEvaluations,
            outlierThresholdPoints: eventRow.outlierThresholdPoints,
            references: referencesOf(forms),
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

const aggregateEvaluationReport = async (report: ReportDocument): Promise<ReportContent["sections"]> => {
    const evaluation = await EvaluationModel.findById(report.filters.evaluationId).lean().exec();
    if (!evaluation) throw new NotFoundError("Avaliação não encontrada.");

    const [project, form, event, names] = await Promise.all([
        ProjectModel.findById(evaluation.projectId).select("name").lean().exec(),
        FormModel.findById(evaluation.formId).select("title sections settings.evaluation scoring.maxScore").lean().exec(),
        evaluation.eventId ? getEventWithMembers(String(evaluation.eventId)) : Promise.resolve(null),
        findEvaluatorNames([evaluatorKeyOf(evaluation)]),
    ]);

    const anonymous = (event as { settings?: { evaluation?: { anonymous?: boolean } } } | null)?.settings?.evaluation?.anonymous === true;
    const label = makeEvaluatorLabeler([evaluatorKeyOf(evaluation)], anonymous, namesAsNullable(names))(evaluatorKeyOf(evaluation));

    const settings = (form?.settings ?? null) as Parameters<typeof resolveGradeMode>[0];
    const maxScore = resolveMaxScore({ settings, scoring: (form as { scoring?: { maxScore?: number | null } } | null)?.scoring ?? null });

    // Comparação com o grupo: avaliações VÁLIDAS do mesmo vínculo (a descartada não conta — mesma regra da nota).
    const peers = await EvaluationModel.find({
        formAssignmentId: evaluation.formAssignmentId,
        status: "completed",
        discarded: { $ne: true },
        finalGrade: { $ne: null },
    })
        .select("finalGrade finalPercentage")
        .lean()
        .exec();

    return buildEvaluationReportSections(
        {
            eventName: requireEventName(report, (event as { name?: string } | null)?.name),
            projectName: project?.name ?? "Projeto removido",
            evaluatorLabel: label,
            anonymous,
            formTitle: form?.title ?? null,
            status: evaluation.status,
            startedLate: evaluation.startedLate === true,
            discarded: evaluation.discarded === true,
            gradeMode: resolveGradeMode(settings),
            gradeSource: evaluation.gradeSource ?? null,
            maxScore,
            finalGrade: evaluation.finalGrade ?? null,
            finalPercentage: evaluation.finalPercentage ?? null,
            submittedAt: evaluation.status === "completed" && (evaluation.submittedAt ?? evaluation.updatedAt) ? new Date((evaluation.submittedAt ?? evaluation.updatedAt) as Date).toISOString() : null,
            generalFeedback: evaluation.generalFeedback?.trim() ? evaluation.generalFeedback : null,
            sections: ((form?.sections ?? []) as unknown as IFormSection[]),
            answers: (evaluation.answers ?? []) as unknown as IEvaluationAnswer[],
            groupComparison:
                peers.length > 1
                    ? {
                          count: peers.length,
                          averageGrade: mean(peers.map((peer) => peer.finalGrade as number)),
                          averagePercentage: mean(peers.map((peer) => (peer.finalPercentage ?? 0) as number)),
                      }
                    : null,
        },
        report.blocks,
    );
};

const AGGREGATORS: Record<ReportDocument["type"], (report: ReportDocument) => Promise<ReportContent["sections"]>> = {
    evaluation: aggregateEvaluationReport,
    project: aggregateProjectReport,
    event: aggregateEventReport,
    comparative: aggregateComparativeReport,
};

/**
 * Monta o CONTEÚDO do relatório (seções já em PT-BR, só os blocos pedidos — D7.3) a partir da consolidação. Nunca lança
 * "pendente": bloco sem dado vira seção "Sem dados"/"Não se aplica". Falha real (evento/projeto sumiu) lança e o
 * processor marca o relatório como `failed` com a mensagem.
 */
export const aggregateReportData = async (report: ReportDocument): Promise<ReportContent> => {
    const aggregate = AGGREGATORS[report.type];
    const sections = await aggregate(report);

    return {
        title: report.title,
        subtitle: [report.eventName, REPORT_TYPE_SUBTITLE[report.type]].filter(Boolean).join(" · ") || null,
        generatedAt: new Date().toISOString(),
        sections,
    };
};
