import { Types } from "mongoose";
import { UserModel } from "@domains/users/models/user.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormModel } from "@domains/forms/models/form.model";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentation-project.model";
import { ReportModel } from "@domains/reports/models/report.model";
import { AppLogModel } from "@domains/logs/models/appLog.model";
import { UsageHourlyModel } from "../models/usageHourly.model";
import type { DashboardRange } from "../helpers/adminDashboard.helpers";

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

/** Eventos publicados em andamento (base de formulários e projetos pendentes). */
export const findInProgressEvents = () =>
    AcademicEventModel.find({ ...ACTIVE_EVENT, status: "in_progress" }).select("_id name slug").lean().exec();

export const getFormsActivity = async (eventIds: Types.ObjectId[], since: Date) => {
    const [activeEventForms, progress, daily, presentationIds] = await Promise.all([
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
        EvaluationModel.aggregate<{ _id: Date; count: number }>([
            { $match: { ...VALID_EVALUATION, eventId: { $in: eventIds }, status: "completed", submittedAt: { $gte: since } } },
            { $group: { _id: { $dateTrunc: { date: "$submittedAt", unit: "day", timezone: "UTC" } }, count: { $sum: 1 } } },
        ]).exec(),
        PresentationModel.find({ status: "in_progress" }).distinct("_id").exec(),
    ]);
    const presentationFormIds = presentationIds.length
        ? await PresentationProjectModel.find({ presentationId: { $in: presentationIds } }).distinct("formIds").exec()
        : [];

    return {
        activeEventForms,
        progress: progress[0] ?? { total: 0, completed: 0 },
        daily,
        activeIndividualForms: presentationFormIds.length,
    };
};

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
