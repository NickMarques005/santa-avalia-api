import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { UserModel } from "@domains/users/models/user.model";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import { toPresentationTimerView, type PresentationTimerView } from "../helpers/presentationTimer.helper";
import { emitPresentationTimer } from "../helpers/presentationSocket.helper";

export type PresentationTimerAction = "start" | "pause" | "reset";

const actorStamp = (userId: string, name: string | null) => ({
  updatedById: new Types.ObjectId(userId),
  updatedByName: name,
  updatedAt: "$$NOW",
});

/** Pausa no servidor (pipeline atômico): soma o trecho rodando ao acumulado. Só pega cronômetro rodando. */
const pauseUpdate = (stamp: Record<string, unknown>) => [
  {
    $set: {
      timer: {
        runningSince: null,
        accumulatedMs: { $add: [{ $ifNull: ["$timer.accumulatedMs", 0] }, { $subtract: ["$$NOW", "$timer.runningSince"] }] },
        ...stamp,
      },
    },
  },
];

/**
 * Cronômetro de um projeto ("Tempo por projeto"). Iniciar/pausar/retomar: qualquer participante (quem avalia) ou a
 * gestão; zerar: só a gestão. Só com a apresentação em andamento e a configuração ligada; no modo "um projeto por
 * vez", só o projeto da vez pode correr. Estourar o tempo só sinaliza — nada trava.
 */
export const controlPresentationTimerService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  action: PresentationTimerAction,
): Promise<PresentationTimerView | null> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");
  const { doc, userId } = await loadPresentationForActor(uid, presentationId, action === "reset" ? "manage" : "view");
  if (doc.status !== "in_progress") throw new ConflictError("O cronômetro só funciona com a apresentação em andamento.");
  if (!doc.settings?.evaluation?.projectTimerMinutes) {
    throw new ConflictError("O tempo por projeto está desligado nas configurações da apresentação.");
  }
  if (!(doc.projectIds ?? []).some((id) => String(id) === projectId)) throw new NotFoundError("Projeto não encontrado.");
  if (action === "start" && doc.settings.evaluation.mode === "sequential" && String(doc.currentProjectId ?? "") !== projectId) {
    throw new ConflictError("No modo um projeto por vez, só o cronômetro do projeto da vez pode correr.");
  }

  const user = await UserModel.findById(userId).select("name").lean().exec();
  const stamp = actorStamp(userId, (user as { name?: string } | null)?.name ?? null);
  const filter = { _id: new Types.ObjectId(projectId), presentationId: new Types.ObjectId(presentationId) };

  if (action === "start") {
    // Já rodando: nada a fazer (dois cliques juntos não reiniciam a contagem).
    await PresentationProjectModel.updateOne({ ...filter, "timer.runningSince": null }, [
      { $set: { timer: { runningSince: "$$NOW", accumulatedMs: { $ifNull: ["$timer.accumulatedMs", 0] }, ...stamp } } },
    ]).exec();
  } else if (action === "pause") {
    await PresentationProjectModel.updateOne({ ...filter, "timer.runningSince": { $ne: null } }, pauseUpdate(stamp)).exec();
  } else {
    await PresentationProjectModel.updateOne(filter, [{ $set: { timer: { runningSince: null, accumulatedMs: 0, ...stamp } } }]).exec();
  }

  const project = await PresentationProjectModel.findOne(filter).select("timer").lean().exec();
  if (!project) throw new NotFoundError("Projeto não encontrado.");
  const view = toPresentationTimerView(project.timer);
  emitPresentationTimer(presentationId, projectId, view);
  return view;
};

/**
 * Pausa automática (sem autor): ao trocar a vez no modo "um projeto por vez" o projeto que saiu para de correr, e ao
 * encerrar a apresentação todos param. Emite o estado novo de cada cronômetro pausado.
 */
export const pauseRunningPresentationTimers = async (presentationId: string, projectIds?: string[]): Promise<void> => {
  const filter = {
    presentationId: new Types.ObjectId(presentationId),
    "timer.runningSince": { $ne: null },
    ...(projectIds ? { _id: { $in: projectIds.map((id) => new Types.ObjectId(id)) } } : {}),
  };
  const running = await PresentationProjectModel.find(filter).select("_id").lean().exec();
  if (running.length === 0) return;
  await PresentationProjectModel.updateMany(
    { _id: { $in: running.map((p) => p._id) }, "timer.runningSince": { $ne: null } },
    pauseUpdate({ updatedAt: "$$NOW", updatedById: "$timer.updatedById", updatedByName: "$timer.updatedByName" }),
  ).exec();
  const paused = await PresentationProjectModel.find({ _id: { $in: running.map((p) => p._id) } }).select("timer").lean().exec();
  for (const project of paused) emitPresentationTimer(presentationId, String(project._id), toPresentationTimerView(project.timer));
};
