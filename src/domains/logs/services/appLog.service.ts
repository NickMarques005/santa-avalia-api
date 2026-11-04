import type { FilterQuery } from "mongoose";
import { AppLogModel, type AppLogCategory, type AppLogDocument, type AppLogLevel } from "../models/appLog.model";
import { accentInsensitiveRegex } from "@utils/helpers/search/accentInsensitiveRegex.helper";

export interface RecordLogInput {
    level: AppLogLevel;
    category: AppLogCategory;
    action: string;
    message: string;
    actor?: AppLogDocument["actor"];
    request?: AppLogDocument["request"];
    details?: Record<string, unknown>;
}

const MAX_MESSAGE_LENGTH = 500;
const MAX_STACK_LENGTH = 2000;

/** Mesmo erro repetido em rajada (ex.: serviço fora do ar) vira uma linha por janela, com a contagem do que foi suprimido. */
const FLOOD_WINDOW_MS = 10_000;
const FLOOD_MAX_KEYS = 500;
const recent = new Map<string, { at: number; suppressed: number }>();

const truncate = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text);

/** `true` quando o registro deve ser gravado (e, nesse caso, devolve quantos iguais foram suprimidos antes). */
const passFloodControl = (input: RecordLogInput): { write: boolean; suppressed: number } => {
    const key = `${input.category}|${input.action}|${input.message}`;
    const now = Date.now();
    const entry = recent.get(key);

    if (entry && now - entry.at < FLOOD_WINDOW_MS) {
        entry.suppressed += 1;
        return { write: false, suppressed: 0 };
    }

    if (recent.size >= FLOOD_MAX_KEYS) recent.clear();
    recent.set(key, { at: now, suppressed: 0 });
    return { write: true, suppressed: entry?.suppressed ?? 0 };
};

/**
 * Grava um registro sem nunca atrapalhar quem chamou: não é `await`ado nos pontos de uso e qualquer falha
 * (banco fora, schema) só vai para o console. Não registre aqui dados pessoais além do e-mail do ator.
 */
export const recordLog = (input: RecordLogInput): void => {
    try {
        const { write, suppressed } = passFloodControl(input);
        if (!write) return;

        const details = { ...input.details, ...(suppressed > 0 ? { suppressedBefore: suppressed } : {}) };
        void AppLogModel.create({
            ...input,
            message: truncate(input.message, MAX_MESSAGE_LENGTH),
            details: Object.keys(details).length > 0 ? details : undefined,
        }).catch((err) => console.error("(logs) Falha ao gravar registro:", err?.message ?? err));
    } catch (err) {
        console.error("(logs) Falha ao preparar registro:", err);
    }
};

/** Registro de erro a partir de um `Error` qualquer (stack truncada em `details`). */
export const recordErrorLog = (
    err: unknown,
    context: Omit<RecordLogInput, "level" | "message" | "details"> & { details?: Record<string, unknown> },
): void => {
    const error = err instanceof Error ? err : new Error(typeof err === "string" ? err : "Erro desconhecido");
    recordLog({
        ...context,
        level: "error",
        message: `${error.name}: ${error.message}`,
        details: {
            ...context.details,
            stack: error.stack ? truncate(error.stack, MAX_STACK_LENGTH) : undefined,
        },
    });
};

export interface ListLogsQuery {
    level?: AppLogLevel;
    category?: AppLogCategory;
    search?: string;
    from?: Date;
    to?: Date;
    page: number;
    limit: number;
}

export interface AppLogItem {
    id: string;
    level: AppLogLevel;
    category: AppLogCategory;
    action: string;
    message: string;
    actor?: AppLogDocument["actor"];
    request?: AppLogDocument["request"];
    details?: Record<string, unknown>;
    createdAt: string;
}

const buildFilter = (query: Pick<ListLogsQuery, "level" | "category" | "search" | "from" | "to">): FilterQuery<AppLogDocument> => {
    const filter: FilterQuery<AppLogDocument> = {};
    if (query.level) filter.level = query.level;
    if (query.category) filter.category = query.category;
    if (query.from || query.to) {
        filter.createdAt = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) };
    }
    if (query.search) {
        const regex = accentInsensitiveRegex(query.search);
        if (regex) filter.$or = [{ message: regex }, { action: regex }, { "actor.email": regex }, { "request.path": regex }];
    }
    return filter;
};

export const listLogs = async (query: ListLogsQuery): Promise<{ items: AppLogItem[]; total: number }> => {
    const filter = buildFilter(query);
    const [docs, total] = await Promise.all([
        AppLogModel.find(filter)
            .sort({ createdAt: -1 })
            .skip((query.page - 1) * query.limit)
            .limit(query.limit)
            .lean()
            .exec(),
        AppLogModel.countDocuments(filter).exec(),
    ]);

    return {
        total,
        items: docs.map((doc) => ({
            id: String(doc._id),
            level: doc.level,
            category: doc.category,
            action: doc.action,
            message: doc.message,
            actor: doc.actor,
            request: doc.request,
            details: doc.details,
            createdAt: doc.createdAt.toISOString(),
        })),
    };
};

export interface LogSummary {
    last24h: Record<AppLogLevel, number>;
    /** Últimos 7 dias (do mais antigo ao mais novo), em UTC. */
    series: { date: string; info: number; warn: number; error: number }[];
    retentionDays: number;
}

const SERIES_DAYS = 7;

export const getLogSummary = async (retentionDays: number): Promise<LogSummary> => {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const sinceSeries = new Date();
    sinceSeries.setUTCHours(0, 0, 0, 0);
    sinceSeries.setUTCDate(sinceSeries.getUTCDate() - (SERIES_DAYS - 1));

    const [byLevel, byDay] = await Promise.all([
        AppLogModel.aggregate<{ _id: AppLogLevel; count: number }>([
            { $match: { createdAt: { $gte: since24h } } },
            { $group: { _id: "$level", count: { $sum: 1 } } },
        ]).exec(),
        AppLogModel.aggregate<{ _id: { day: string; level: AppLogLevel }; count: number }>([
            { $match: { createdAt: { $gte: sinceSeries } } },
            {
                $group: {
                    _id: { day: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "UTC" } }, level: "$level" },
                    count: { $sum: 1 },
                },
            },
        ]).exec(),
    ]);

    const last24h: Record<AppLogLevel, number> = { info: 0, warn: 0, error: 0 };
    byLevel.forEach((row) => (last24h[row._id] = row.count));

    const series = Array.from({ length: SERIES_DAYS }, (_, index) => {
        const day = new Date(sinceSeries);
        day.setUTCDate(day.getUTCDate() + index);
        return { date: day.toISOString().slice(0, 10), info: 0, warn: 0, error: 0 };
    });
    byDay.forEach((row) => {
        const point = series.find((entry) => entry.date === row._id.day);
        if (point) point[row._id.level] = row.count;
    });

    return { last24h, series, retentionDays };
};
