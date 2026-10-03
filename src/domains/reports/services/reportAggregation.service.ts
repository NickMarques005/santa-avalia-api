import { Types } from "mongoose";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { UserModel } from "@domains/users/models/user.model";
import { ReportDocument } from "@app-types/models/report.model.types";

/**
 * Resultado de 1 bloco agregado. `available: false` sinaliza um bloco cujo
 * dado depende da camada de consolidação (Tarefa 4 Fase B —
 * `Project.totalGrade`, outliers, desvio padrão — RDN Relatórios ainda não
 * implementado neste backend). Nunca lançar erro por isso: o relatório é
 * gerado mesmo assim, só com aquele bloco marcado como pendente — decisão
 * desta sessão (ver docs/rdns/RDN-reports-backend-requests.md §9).
 */
export interface AggregatedBlock {
    available: boolean;
    data: unknown;
    pendingReason?: string;
}

export interface ReportAggregationResult {
    mandatory: Record<string, unknown>;
    blocks: Record<string, AggregatedBlock>;
}

const CONSOLIDATION_PENDING_REASON =
    "Depende da camada de consolidação entre avaliadores (Tarefa 4 Fase B), ainda não implementada no backend.";

const pending = (): AggregatedBlock => ({ available: false, data: null, pendingReason: CONSOLIDATION_PENDING_REASON });

const aggregateEvaluationReport = async (report: ReportDocument): Promise<ReportAggregationResult> => {
    const evaluationId = report.filters.evaluationId;
    const evaluation = await EvaluationModel.findById(evaluationId).lean().exec();
    if (!evaluation) {
        return { mandatory: { evaluationId: String(evaluationId) }, blocks: {} };
    }

    const [project, evaluator] = await Promise.all([
        ProjectModel.findById(evaluation.projectId).select("name").lean().exec(),
        UserModel.findById(evaluation.evaluatorId).select("name").lean().exec(),
    ]);

    // Múltiplos avaliadores no mesmo formAssignment/round — gate de form_average_comparison (RDN §2).
    const evaluatorsInAssignment = await EvaluationModel.countDocuments({
        formAssignmentId: evaluation.formAssignmentId,
        round: evaluation.round,
    }).exec();

    const blocks: Record<string, AggregatedBlock> = {
        answers_breakdown: { available: true, data: evaluation.answers },
        // Score por seção exigiria re-rodar calculateSectionScore (scoreCalculator.ts) contra Form.sections —
        // fora do escopo desta passada estrutural, fica como próxima tarefa.
        section_breakdown: pending(),
        form_average_comparison:
            evaluatorsInAssignment > 1
                ? pending()
                : { available: true, data: null, pendingReason: "Só 1 avaliador neste formAssignment/round." },
        evaluator_feedback: { available: true, data: evaluation.generalFeedback ?? null },
    };

    return {
        mandatory: {
            projectName: project?.name ?? null,
            evaluatorName: (evaluator as any)?.name ?? null,
            score: evaluation.finalGrade ?? null,
            status: evaluation.status,
        },
        blocks,
    };
};

const aggregateProjectReport = async (report: ReportDocument): Promise<ReportAggregationResult> => {
    const projectId = report.filters.projectId;
    const project = await ProjectModel.findById(projectId).lean().exec();
    if (!project) {
        return { mandatory: { projectId: String(projectId) }, blocks: {} };
    }

    const evaluations = await EvaluationModel.find({ projectId, status: "completed" })
        .select("evaluatorId finalGrade gradeSource generalFeedback")
        .lean()
        .exec();

    const evaluatorIds = evaluations.map((e) => e.evaluatorId);
    const evaluators = await UserModel.find({ _id: { $in: evaluatorIds } }).select("name").lean().exec();
    const evaluatorNameById = new Map(evaluators.map((u) => [String(u._id), (u as any).name as string]));

    const blocks: Record<string, AggregatedBlock> = {
        per_evaluator_grades: {
            available: true,
            data: evaluations.map((e) => ({
                evaluatorId: String(e.evaluatorId),
                evaluatorName: evaluatorNameById.get(String(e.evaluatorId)) ?? null,
                grade: e.finalGrade ?? null,
                gradeSource: e.gradeSource ?? null,
            })),
        },
        section_breakdown: pending(),
        std_deviation: pending(),
        outliers: pending(),
        evaluator_feedback: {
            available: true,
            data: evaluations.map((e) => ({ evaluatorId: String(e.evaluatorId), feedback: e.generalFeedback ?? null })),
        },
        event_average_comparison: pending(),
        attention_flag: pending(),
        score_chart: pending(),
    };

    return {
        mandatory: {
            projectName: project.name,
            groupMembers: project.groupMembers,
            // Nunca escrito por nenhum fluxo hoje — sempre null até a Tarefa 4 Fase B existir.
            totalGrade: project.totalGrade ?? null,
        },
        blocks,
    };
};

const aggregateEventReport = async (report: ReportDocument): Promise<ReportAggregationResult> => {
    const eventId = report.filters.eventId;
    const eventObjectId = new Types.ObjectId(String(eventId));

    const [totalProjects, statusRows, evaluatorRows, unevaluatedProjects] = await Promise.all([
        ProjectModel.countDocuments({ eventId: eventObjectId, isDeleted: { $ne: true } }).exec(),
        EvaluationModel.aggregate([
            { $match: { eventId: eventObjectId } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        EvaluationModel.aggregate([
            { $match: { eventId: eventObjectId } },
            {
                $group: {
                    _id: "$evaluatorId",
                    assignedCount: { $sum: 1 },
                    completedCount: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
                },
            },
        ]),
        ProjectModel.aggregate([
            { $match: { eventId: eventObjectId, isDeleted: { $ne: true } } },
            {
                $lookup: {
                    from: "evaluations",
                    let: { projectId: "$_id" },
                    pipeline: [{ $match: { $expr: { $and: [{ $eq: ["$projectId", "$$projectId"] }, { $eq: ["$status", "completed"] }] } } }],
                    as: "completedEvaluations",
                },
            },
            { $match: { completedEvaluations: { $size: 0 } } },
            { $project: { name: 1 } },
        ]),
    ]);

    const completed = statusRows.find((r: any) => r._id === "completed")?.count ?? 0;
    const totalEvaluations = statusRows.reduce((sum: number, r: any) => sum + r.count, 0);

    const evaluatorIds = evaluatorRows.map((r: any) => r._id);
    const evaluators = await UserModel.find({ _id: { $in: evaluatorIds } }).select("name").lean().exec();
    const evaluatorNameById = new Map(evaluators.map((u) => [String(u._id), (u as any).name as string]));

    const blocks: Record<string, AggregatedBlock> = {
        project_ranking: pending(),
        score_distribution_chart: pending(),
        evaluator_participation: {
            available: true,
            data: evaluatorRows.map((r: any) => ({
                evaluatorId: String(r._id),
                evaluatorName: evaluatorNameById.get(String(r._id)) ?? null,
                assignedCount: r.assignedCount,
                completedCount: r.completedCount,
            })),
        },
        unevaluated_projects: { available: true, data: unevaluatedProjects.map((p: any) => ({ id: String(p._id), name: p.name })) },
        discipline_breakdown: pending(),
        attention_flag: pending(),
    };

    return {
        mandatory: {
            totalProjects,
            completedEvaluations: completed,
            pendingEvaluations: totalEvaluations - completed,
        },
        blocks,
    };
};

const aggregateComparativeReport = async (report: ReportDocument): Promise<ReportAggregationResult> => {
    // Ranking depende de Project.totalGrade, nunca calculado hoje (ver aggregateProjectReport) —
    // então a tabela mandatória inteira fica pendente, não só um bloco opcional.
    return {
        mandatory: { ranking: null, pendingReason: CONSOLIDATION_PENDING_REASON },
        blocks: {
            top_n_highlight: pending(),
            attention_flag: pending(),
            scatter_chart: pending(),
        },
    };
};

export const aggregateReportData = async (report: ReportDocument): Promise<ReportAggregationResult> => {
    switch (report.type) {
        case "evaluation":
            return aggregateEvaluationReport(report);
        case "project":
            return aggregateProjectReport(report);
        case "event":
            return aggregateEventReport(report);
        case "comparative":
            return aggregateComparativeReport(report);
    }
};
