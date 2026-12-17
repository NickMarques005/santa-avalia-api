import { Types } from "mongoose";
import { UserModel } from "@domains/users/models/user.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentationProject.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { AwardModel } from "@domains/awards/models/award.model";
import { FormTemplateModel } from "@domains/templates/form/models/formTemplate.model";
import { ReportModel } from "@domains/reports/models/report.model";
import { AppLogModel } from "@domains/logs/models/appLog.model";
import { UsageHourlyModel } from "../models/usageHourly.model";
import type { DashboardRange } from "../helpers/adminDashboard.helper";

const DAY_MS = 24 * 3_600_000;
const ACTIVE_EVENT = { isDeleted: { $ne: true }, isArchived: { $ne: true }, isPublished: true };
const NOT_TRASHED = { isDeleted: { $ne: true } };
const VALID_EVALUATION = { discarded: { $ne: true } };

const bucketExpr = (field: string, range: DashboardRange) => ({
    $dateTrunc: { date: `$${field}`, unit: range.unit, timezone: "UTC" },
});

/** Números dos cards do topo. */
export const getDashboardCounts = async (now: Date) => {
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const monthAgo = new Date(now.getTime() - 30 * DAY_MS);
    const dayAgo = new Date(now.getTime() - DAY_MS);
    const users = { isDeleted: false };
    const events = { isDeleted: { $ne: true } };
    const reports = { ...NOT_TRASHED, status: { $ne: "failed" }, createdAt: { $gte: monthAgo } };

    const [
        activeUsers,
        newUsers,
        totalEvents,
        inProgressEvents,
        upcomingEvents,
        generatedReports,
        exportedReports,
        alerts,
    ] = await Promise.all([
        UserModel.countDocuments({ ...users, status: "active" }).exec(),
        UserModel.countDocuments({ ...users, createdAt: { $gte: weekAgo } }).exec(),
        AcademicEventModel.countDocuments(events).exec(),
        AcademicEventModel.countDocuments({ ...events, status: "in_progress" }).exec(),
        AcademicEventModel.countDocuments({ ...events, status: "upcoming" }).exec(),
        ReportModel.countDocuments(reports).exec(),
        ReportModel.countDocuments({ ...reports, lastDownloadedAt: { $ne: null } }).exec(),
        AppLogModel.aggregate<{ _id: string; n: number }>([
            { $match: { createdAt: { $gte: dayAgo }, level: { $in: ["warn", "error"] } } },
            { $group: { _id: "$level", n: { $sum: 1 } } },
        ]).exec(),
    ]);

    const byLevel = Object.fromEntries(alerts.map((row) => [row._id, row.n]));
    return {
        users: { active: activeUsers, newLast7Days: newUsers },
        events: { total: totalEvents, inProgress: inProgressEvents, upcoming: upcomingEvents },
        reports: { generatedLast30Days: generatedReports, exportedLast30Days: exportedReports },
        alerts: { last24h: (byLevel.warn ?? 0) + (byLevel.error ?? 0), errors: byLevel.error ?? 0 },
    };
};

/** Avaliações enviadas por bucket, no sistema todo (evento e apresentação). */
export const aggregateSubmissionBuckets = (range: DashboardRange) =>
    EvaluationModel.aggregate<{ _id: Date; count: number }>([
        { $match: { ...VALID_EVALUATION, status: "completed", submittedAt: { $gte: range.from, $lte: range.to } } },
        { $group: { _id: bucketExpr("submittedAt", range), count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
    ]).exec();

const unionSize = (field: string) => ({
    $size: { $reduce: { input: field, initialValue: [], in: { $setUnion: ["$$value", "$$this"] } } },
});

/** Logins, usuários únicos e forms distintos por bucket + totais do período (únicos no período inteiro). */
export const aggregateUsage = async (range: DashboardRange) => {
    const match = { $match: { hour: { $gte: range.from, $lte: range.to } } };
    const [buckets, [totals]] = await Promise.all([
        UsageHourlyModel.aggregate<{ _id: Date; logins: number; activeUsers: number; formsEdited: number }>([
            match,
            {
                $group: {
                    _id: bucketExpr("hour", range),
                    logins: { $sum: "$logins" },
                    uids: { $push: "$activeUids" },
                    forms: { $push: "$editedFormIds" },
                },
            },
            { $project: { logins: 1, activeUsers: unionSize("$uids"), formsEdited: unionSize("$forms") } },
            { $sort: { _id: 1 } },
        ]).exec(),
        UsageHourlyModel.aggregate<{ logins: number; activeUsers: number; formsEdited: number }>([
            match,
            { $group: { _id: null, logins: { $sum: "$logins" }, uids: { $push: "$activeUids" }, forms: { $push: "$editedFormIds" } } },
            { $project: { _id: 0, logins: 1, activeUsers: unionSize("$uids"), formsEdited: unionSize("$forms") } },
        ]).exec(),
    ]);
    return { buckets, totals: totals ?? { logins: 0, activeUsers: 0, formsEdited: 0 } };
};

/** Eventos publicados em andamento (faixa "Agora" dos cards de formulários e projetos). */
export const findInProgressEvents = () =>
    AcademicEventModel.find({ ...ACTIVE_EVENT, status: "in_progress" }).select("_id name slug").lean().exec();

/** Acervo de formulários: fora da lixeira por tipo, criados em 30d, rascunhos parados, lixeira vencendo, modelos. */
export const getFormsCollection = async (now: Date) => {
    const monthAgo = new Date(now.getTime() - 30 * DAY_MS);
    const inAWeek = new Date(now.getTime() + 7 * DAY_MS);
    const [byType, createdLast30Days, staleDrafts, trashExpiringSoon, templates] = await Promise.all([
        FormModel.aggregate<{ _id: string; count: number }>([
            { $match: NOT_TRASHED },
            { $group: { _id: "$type", count: { $sum: 1 } } },
        ]).exec(),
        FormModel.countDocuments({ ...NOT_TRASHED, createdAt: { $gte: monthAgo } }).exec(),
        FormModel.countDocuments({ ...NOT_TRASHED, status: "draft", updatedAt: { $lt: monthAgo } }).exec(),
        FormModel.countDocuments({ isDeleted: true, trashExpiresAt: { $gte: now, $lte: inAWeek } }).exec(),
        FormTemplateModel.countDocuments({ ...NOT_TRASHED, isArchived: { $ne: true } }).exec(),
    ]);
    return { byType, createdLast30Days, staleDrafts, trashExpiringSoon, templates };
};

/** Formulários em uso agora: publicados em eventos em andamento + os de apresentações em andamento. */
export const getLiveForms = async (eventIds: Types.ObjectId[]) => {
    const [eventForms, progress, presentationIds] = await Promise.all([
        FormModel.countDocuments({ type: "event", eventId: { $in: eventIds }, status: "published" }).exec(),
        EvaluationModel.aggregate<{ total: number; completed: number }>([
            { $match: { ...VALID_EVALUATION, eventId: { $in: eventIds } } },
            {
                $group: {
                    _id: null,
                    total: { $sum: 1 },
                    completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
                },
            },
        ]).exec(),
        PresentationModel.find({ status: "in_progress" }).distinct("_id").exec(),
    ]);
    const presentationFormIds = presentationIds.length
        ? await PresentationProjectModel.find({ presentationId: { $in: presentationIds } }).distinct("formIds").exec()
        : [];
    return {
        eventForms,
        presentationForms: presentationFormIds.length,
        presentations: presentationIds.length,
        progress: progress[0] ?? { total: 0, completed: 0 },
    };
};

/** Projetos fora da lixeira por status do evento (eventos excluídos e cancelados ficam de fora). */
export const aggregateProjectsByEventStatus = (since: Date) =>
    ProjectModel.aggregate<{ _id: string; count: number; recent: number }>([
        { $match: NOT_TRASHED },
        {
            $lookup: {
                from: AcademicEventModel.collection.name,
                localField: "eventId",
                foreignField: "_id",
                pipeline: [{ $match: { isDeleted: { $ne: true } } }, { $project: { status: 1 } }],
                as: "event",
            },
        },
        { $unwind: "$event" },
        { $match: { "event.status": { $ne: "cancelled" } } },
        {
            $group: {
                _id: "$event.status",
                count: { $sum: 1 },
                recent: { $sum: { $cond: [{ $gte: ["$createdAt", since] }, 1, 0] } },
            },
        },
    ]).exec();

/** Eventos terminados (encerrados/concluídos) fora da lixeira, com a data de divulgação do resultado. */
export const findFinishedEvents = async () => {
    const events = await AcademicEventModel.find({ isDeleted: { $ne: true }, status: { $in: ["closed", "completed"] } })
        .select("_id lifecycle.resultsPublishedAt")
        // `lifecycle` é do schema do ciclo de vida, não do tipo do documento.
        .lean<{ _id: Types.ObjectId; lifecycle?: { resultsPublishedAt?: Date | null } }[]>()
        .exec();
    return events.map((event) => ({ _id: event._id, resultsPublishedAt: event.lifecycle?.resultsPublishedAt ?? null }));
};

/** Nos eventos dados: avaliações enviadas e projetos distintos com "não compareceu". */
export const getFinishedEvaluationStats = async (eventIds: Types.ObjectId[]) => {
    const [completed, noShowProjects] = await Promise.all([
        EvaluationModel.countDocuments({ ...VALID_EVALUATION, eventId: { $in: eventIds }, status: "completed" }).exec(),
        EvaluationModel.distinct("projectId", { ...VALID_EVALUATION, eventId: { $in: eventIds }, status: "no_show" }).exec(),
    ]);
    return { completed, noShowProjects: noShowProjects.length };
};

/** Eventos (entre os dados) que têm pelo menos um prêmio. */
export const findEventIdsWithAwards = (eventIds: Types.ObjectId[]) =>
    AwardModel.distinct("ownerId", { ownerType: "event", ownerId: { $in: eventIds } }).exec();

/** Avaliações (não descartadas) por evento × projeto × status. */
export const aggregateProjectStatusByEvent = (eventIds: Types.ObjectId[]) =>
    EvaluationModel.aggregate<{ _id: { eventId: Types.ObjectId; projectId: Types.ObjectId; status: string }; count: number }>([
        { $match: { ...VALID_EVALUATION, eventId: { $in: eventIds } } },
        { $group: { _id: { eventId: "$eventId", projectId: "$projectId", status: "$status" }, count: { $sum: 1 } } },
    ]).exec();

/** Candidatos a "precisa de atenção": iniciar atrasado, em andamento, terminados sem resultado divulgado. */
export const findAttentionCandidates = (now: Date, resultsPendingBefore: Date) =>
    AcademicEventModel.find({
        ...ACTIVE_EVENT,
        $or: [
            { status: "upcoming", effectiveStartAt: { $lt: now } },
            { status: "in_progress" },
            {
                status: { $in: ["closed", "completed"] },
                resultsPublishedAt: null,
                $or: [
                    { actualEndAt: { $lt: resultsPendingBefore } },
                    { actualEndAt: null, effectiveEndAt: { $lt: resultsPendingBefore } },
                ],
            },
        ],
    })
        .lean()
        .exec();

/** Relatórios fora da lixeira por tipo: total, exportados e o último gerado. */
export const aggregateReportsByType = () =>
    ReportModel.aggregate<{ _id: string; count: number; exportedCount: number; lastGeneratedAt: Date | null }>([
        { $match: { ...NOT_TRASHED, status: { $ne: "failed" } } },
        {
            $group: {
                _id: "$type",
                count: { $sum: 1 },
                exportedCount: { $sum: { $cond: [{ $ne: [{ $ifNull: ["$lastDownloadedAt", null] }, null] }, 1, 0] } },
                lastGeneratedAt: { $max: "$createdAt" },
            },
        },
    ]).exec();
