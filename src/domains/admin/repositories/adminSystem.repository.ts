// Consultas usadas por adminSystem.service (extraídas do service: só acesso a dados, sem regra).
import { AppLogModel } from "@domains/logs/models/appLog.model";

export const aggregateAppLogsForCountRecentLogs = (since: Date) =>
    AppLogModel.aggregate<{ _id: string; count: number }>([
          { $match: { createdAt: { $gte: since }, level: { $in: ["error", "warn"] } } },
          { $group: { _id: "$level", count: { $sum: 1 } } },
        ]).exec();
