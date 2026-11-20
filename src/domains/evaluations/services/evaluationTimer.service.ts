import { Types, type FilterQuery } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import { toEvaluationTimerView, type EvaluationTimerView } from "../utils/evaluationTimer.helper";
import type { EvaluationDocument } from "@app-types/models/evaluation.model.types";
import { stopRunningTimersWhere } from "../repositories/evaluations.repository";

/**
 * Núcleo do cronômetro de uma avaliação (evento: "Tempo por avaliação"; apresentação: "Tempo por projeto"). Quem chama
 * aplica as regras do contexto (permissão, status do evento/apresentação, configuração ligada) e emite o socket.
 * Tudo em pipeline atômico no servidor (`$$NOW`): dois cliques juntos não reiniciam nem somam em dobro.
 */

export type EvaluationTimerAction = "start" | "pause" | "reset";

/** Ainda dá para (re)começar a contar: a avaliação está aberta. Fora disso o cronômetro está ENCERRADO (só o tempo usado). */
export const TIMER_OPEN_STATUSES = ["scheduled", "available", "overdue", "in_progress"];

const actorStamp = (userId: string, name: string | null) => ({
  updatedById: new Types.ObjectId(userId),
  updatedByName: name,
  updatedAt: "$$NOW",
});

/** Soma o trecho rodando ao acumulado e para. */
const stopUpdate = (stamp: Record<string, unknown>) => [
  {
    $set: {
      timer: {
        runningSince: null,
        accumulatedMs: {
          $add: [{ $ifNull: ["$timer.accumulatedMs", 0] }, { $subtract: ["$$NOW", "$timer.runningSince"] }],
        },
        ...stamp,
      },
    },
  },
];

/** Iniciar/retomar, pausar ou zerar o cronômetro de UMA avaliação (`filter` já identifica a avaliação). */
export const applyEvaluationTimerAction = async (
  filter: FilterQuery<EvaluationDocument>,
  action: EvaluationTimerAction,
  actor: { userId: string; name: string | null },
): Promise<EvaluationTimerView | null> => {
  const stamp = actorStamp(actor.userId, actor.name);
  if (action === "start") {
    // Já rodando: nada a fazer.
    await EvaluationModel.updateOne({ ...filter, $or: [{ timer: null }, { "timer.runningSince": null }] }, [
      { $set: { timer: { runningSince: "$$NOW", accumulatedMs: { $ifNull: ["$timer.accumulatedMs", 0] }, ...stamp } } },
    ]).exec();
  } else if (action === "pause") {
    await EvaluationModel.updateOne({ ...filter, "timer.runningSince": { $ne: null } }, stopUpdate(stamp)).exec();
  } else {
    await EvaluationModel.updateOne(filter, [{ $set: { timer: { runningSince: null, accumulatedMs: 0, ...stamp } } }]).exec();
  }
  const updated = await EvaluationModel.findOne(filter).select("timer").lean().exec();
  return updated ? toEvaluationTimerView(updated.timer) : null;
};

/**
 * Para todos os cronômetros correndo do filtro, sem autor (pausa por bloqueio, ou fim por envio/encerramento — o que
 * diferencia "pausado" de "encerrado" é o status da avaliação). Devolve o estado novo de cada um para o socket.
 */
export const stopRunningEvaluationTimers = async (
  filter: FilterQuery<EvaluationDocument>,
): Promise<Array<{ evaluationId: string; projectId: string; evaluatorId: string | null; timer: EvaluationTimerView | null }>> => {
  const running = await EvaluationModel.find({ ...filter, "timer.runningSince": { $ne: null } }).select("_id").lean().exec();
  if (running.length === 0) return [];
  const ids = running.map((row) => row._id);
  await stopRunningTimersWhere({ _id: { $in: ids } });
  const stopped = await EvaluationModel.find({ _id: { $in: ids } }).select("projectId evaluatorId timer").lean().exec();
  return stopped.map((row) => ({
    evaluationId: String(row._id),
    projectId: String(row.projectId),
    evaluatorId: row.evaluatorId ? String(row.evaluatorId) : null,
    timer: toEvaluationTimerView(row.timer),
  }));
};
