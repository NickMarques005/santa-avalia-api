// Consultas usadas por appLog.service (extraídas do service: só acesso a dados, sem regra).
import { AppLogModel, type AppLogDocument, type AppLogLevel } from "../models/appLog.model";
import type { RecordLogInput } from "../services/appLog.service";
import type { FilterQuery } from "mongoose";

/** Grava o registro (mensagem já truncada por quem chama). Falha de escrita só vai ao console — log nunca derruba a ação. */
export const createAppLogForRecordLog = (input: RecordLogInput, message: string, details: { suppressedBefore?: number | undefined }) =>
    AppLogModel.create({
        ...input,
        message,
        details: Object.keys(details).length > 0 ? details : undefined,
    }).catch((err) => console.error("(logs) Falha ao gravar registro:", err?.message ?? err));

export const findAppLogsForLogs = (filter: FilterQuery<AppLogDocument>, page: number, limit: number) =>
    AppLogModel.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean()
                .exec();

export const countAppLogsForLogs = (filter: FilterQuery<AppLogDocument>) =>
    AppLogModel.countDocuments(filter).exec();

export const aggregateAppLogsForLogSummary = (since24h: Date) =>
    AppLogModel.aggregate<{ _id: AppLogLevel; count: number }>([
                { $match: { createdAt: { $gte: since24h } } },
                { $group: { _id: "$level", count: { $sum: 1 } } },
            ]).exec();

export const aggregateAppLogsForLogSummary2 = (sinceSeries: Date) =>
    AppLogModel.aggregate<{ _id: { day: string; level: AppLogLevel }; count: number }>([
                { $match: { createdAt: { $gte: sinceSeries } } },
                {
                    $group: {
                        _id: { day: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "UTC" } }, level: "$level" },
                        count: { $sum: 1 },
                    },
                },
            ]).exec();
