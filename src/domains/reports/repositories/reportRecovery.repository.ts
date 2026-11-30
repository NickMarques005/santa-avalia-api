// Consultas usadas por reportRecovery.service (extraídas do service: só acesso a dados, sem regra).
import { ReportModel } from "../models/report.model";
import type { Types } from "mongoose";

export const updateReportForMarkFailed = (reportId: unknown, fromStatus: string, errorMessage: string) =>
    ReportModel.findOneAndUpdate(
            { _id: reportId, status: fromStatus },
            { $set: { status: "failed", errorMessage } },
            { new: true },
        ).exec();

export const findReportsForReconcileStuckReports = (now: Date, REQUESTED_STUCK_AFTER_MS: number, SWEEP_LIMIT: number) =>
    ReportModel.find({
            status: "requested",
            updatedAt: { $lt: new Date(now.getTime() - REQUESTED_STUCK_AFTER_MS) },
        })
            .select("_id persistRequested generationAttempts")
            .limit(SWEEP_LIMIT)
            .lean()
            .exec();

export const updateReportForReconcileStuckReports = (stuckId: Types.ObjectId) =>
    ReportModel.updateOne({ _id: stuckId, status: "requested" }, { $set: { errorMessage: null } }).exec();

export const findReportsForReconcileStuckReports2 = (now: Date, GENERATING_STUCK_AFTER_MS: number, SWEEP_LIMIT: number) =>
    ReportModel.find({
            status: "generating",
            updatedAt: { $lt: new Date(now.getTime() - GENERATING_STUCK_AFTER_MS) },
        })
            .select("_id persistRequested generationAttempts")
            .limit(SWEEP_LIMIT)
            .lean()
            .exec();

export const updateReportForReconcileStuckReports2 = (stuckId: Types.ObjectId, now: Date, GENERATING_STUCK_AFTER_MS: number) =>
    ReportModel.findOneAndUpdate(
                    { _id: stuckId, status: "generating", updatedAt: { $lt: new Date(now.getTime() - GENERATING_STUCK_AFTER_MS) } },
                    { $set: { status: "requested", errorMessage: null } },
                    { new: true },
                ).exec();
