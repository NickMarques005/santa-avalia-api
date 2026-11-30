// Consultas usadas por usageRecorder.service (extraídas do service: só acesso a dados, sem regra).
import { UsageHourlyModel } from "../models/usageHourly.model";

export const updateUsageHourlyForBump = (startOfHourValue: Date, update: Record<string, unknown>) =>
    UsageHourlyModel.updateOne({ hour: startOfHourValue }, update, { upsert: true })
            .exec()
            .catch((err) => console.error("Erro ao registrar uso:", err));
