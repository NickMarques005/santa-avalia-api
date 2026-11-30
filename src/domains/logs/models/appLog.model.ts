import { Model, Schema, model } from "mongoose";
import { APP_LOG_RETENTION_DAYS } from "../constants/appLog.constants";

export const APP_LOG_LEVELS = ["info", "warn", "error"] as const;
export type AppLogLevel = (typeof APP_LOG_LEVELS)[number];

export const APP_LOG_CATEGORIES = ["http", "job", "admin", "system"] as const;
export type AppLogCategory = (typeof APP_LOG_CATEGORIES)[number];

/** Quanto tempo um registro fica no banco; o próprio Mongo apaga depois (índice TTL). */

export interface AppLogDocument {
    level: AppLogLevel;
    category: AppLogCategory;
    /** Código curto e estável do que aconteceu (ex.: `http.500`, `job.failed`, `admin.write`). */
    action: string;
    message: string;
    actor?: { uid?: string; email?: string };
    request?: { method?: string; path?: string; status?: number; ip?: string };
    /** Contexto extra pequeno (nome do job, stack truncada...). Nunca corpo de requisição nem segredos. */
    details?: Record<string, unknown>;
    createdAt: Date;
}

/**
 * Registro operacional para o painel do admin (erros do servidor, falhas de jobs, ações administrativas).
 * NÃO substitui o console/log da infraestrutura: guarda só o que ajuda a administrar o app, por 30 dias.
 * Escrito sempre por `recordLog` (appLog.service), que nunca lança nem derruba a requisição.
 */
const appLogSchema = new Schema<AppLogDocument>(
    {
        level: { type: String, enum: APP_LOG_LEVELS, required: true },
        category: { type: String, enum: APP_LOG_CATEGORIES, required: true },
        action: { type: String, required: true },
        message: { type: String, required: true },
        actor: { uid: String, email: String, _id: false },
        request: { method: String, path: String, status: Number, ip: String, _id: false },
        details: Schema.Types.Mixed,
        createdAt: { type: Date, default: Date.now, required: true },
    },
    { versionKey: false },
);

appLogSchema.index({ createdAt: -1 });
appLogSchema.index({ level: 1, createdAt: -1 });
appLogSchema.index({ category: 1, createdAt: -1 });
appLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: APP_LOG_RETENTION_DAYS * 24 * 60 * 60 });

export const AppLogModel: Model<AppLogDocument> = model<AppLogDocument>("AppLog", appLogSchema);
