import { Model, Schema, Types, model } from "mongoose";

/** Quanto tempo o histórico de uso fica no banco; o próprio Mongo apaga depois (índice TTL). */
export const USAGE_RETENTION_DAYS = 400;

export interface UsageHourlyDocument {
    /** Início da hora (UTC). Um documento por hora. */
    hour: Date;
    logins: number;
    /** UIDs (Firebase) de quem usou o app nessa hora — só para contar únicos. */
    activeUids: string[];
    /** Formulários que tiveram a estrutura salva nessa hora — só para contar distintos. */
    editedFormIds: Types.ObjectId[];
}

/** Agregado de uso por hora que alimenta "Atividade de usuários" no Painel do admin. */
const usageHourlySchema = new Schema<UsageHourlyDocument>(
    {
        hour: { type: Date, required: true },
        logins: { type: Number, default: 0 },
        activeUids: { type: [String], default: [] },
        editedFormIds: { type: [Schema.Types.ObjectId], default: [] },
    },
    { versionKey: false },
);

// Um único índice em `hour`: unique (um documento por hora) + TTL (retenção).
usageHourlySchema.index({ hour: 1 }, { unique: true, expireAfterSeconds: USAGE_RETENTION_DAYS * 24 * 60 * 60 });

export const UsageHourlyModel: Model<UsageHourlyDocument> = model<UsageHourlyDocument>(
    "UsageHourly",
    usageHourlySchema,
    "usage_hourly",
);
