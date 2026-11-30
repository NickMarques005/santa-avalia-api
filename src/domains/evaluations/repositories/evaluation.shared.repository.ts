import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import { IEvaluation } from "@domains/evaluations/models/evaluation.model.types";

export type NewEvaluationPayload = Partial<IEvaluation> & { createdBy?: Types.ObjectId | null };

/**
 * Para o cronômetro (soma o trecho rodando ao acumulado) de quem casar com o filtro e estiver correndo — usado pelos
 * bloqueios (pausa) e pelo núcleo do cronômetro. Sem autor: mantém quem mexeu por último.
 */
export const stopRunningTimersWhere = (filter: Record<string, unknown>) =>
    EvaluationModel.updateMany({ ...filter, "timer.runningSince": { $ne: null } }, [
        {
            $set: {
                timer: {
                    runningSince: null,
                    accumulatedMs: { $add: [{ $ifNull: ["$timer.accumulatedMs", 0] }, { $subtract: ["$NOW", "$timer.runningSince"] }] },
                    updatedById: "$timer.updatedById",
                    updatedByName: "$timer.updatedByName",
                    updatedAt: "$NOW",
                },
            },
        },
    ]).exec();
