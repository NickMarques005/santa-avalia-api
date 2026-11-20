import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { UserModel } from "@domains/users/models/user.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import type { EvaluationTimerView } from "@domains/evaluations/utils/evaluationTimer.helper";
import {
  applyEvaluationTimerAction,
  stopRunningEvaluationTimers,
  TIMER_OPEN_STATUSES,
  type EvaluationTimerAction,
} from "@domains/evaluations/services/evaluationTimer.service";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import { emitPresentationTimer } from "../helpers/presentationSocket.helper";

export type PresentationTimerAction = EvaluationTimerAction;

/**
 * Cronômetro de UMA avaliação ("Tempo por projeto"), controlado na tela de avaliar. Iniciar/pausar/retomar: só o
 * próprio avaliador; zerar: só a gestão. Só com a apresentação em andamento e a configuração ligada; no modo "um
 * projeto por vez", só o projeto da vez pode correr. Estourar o tempo só sinaliza — nada trava.
 */
export const controlPresentationEvaluationTimerService = async (
  uid: string,
  presentationId: string,
  evaluationId: string,
  action: PresentationTimerAction,
): Promise<{ evaluationId: string; projectId: string; timer: EvaluationTimerView | null }> => {
  if (!Types.ObjectId.isValid(evaluationId)) throw new BadRequestError("ID inválido.");
  const { doc, userId, canManage } = await loadPresentationForActor(uid, presentationId, action === "reset" ? "manage" : "view");
  if (doc.status !== "in_progress") throw new ConflictError("O cronômetro só funciona com a apresentação em andamento.");
  if (!doc.settings?.evaluation?.projectTimerMinutes) {
    throw new ConflictError("O tempo por projeto está desligado nas configurações da apresentação.");
  }

  const filter = {
    _id: new Types.ObjectId(evaluationId),
    presentationId: new Types.ObjectId(presentationId),
    discarded: { $ne: true },
  };
  const evaluation = await EvaluationModel.findOne(filter).select("projectId evaluatorId status").lean().exec();
  if (!evaluation) throw new NotFoundError("Avaliação não encontrada.");
  const projectId = String(evaluation.projectId);

  if (action !== "reset" && String(evaluation.evaluatorId ?? "") !== userId) {
    throw new ForbiddenError("Só o avaliador controla o cronômetro da própria avaliação.");
  }
  if (action === "reset" && !canManage) throw new ForbiddenError("Só quem gerencia a apresentação pode zerar o cronômetro.");
  // Enviada (ou fechada): o cronômetro fica encerrado com o tempo usado — nada de retomar nem zerar.
  if (action !== "pause" && !TIMER_OPEN_STATUSES.includes(evaluation.status)) {
    throw new ConflictError("A avaliação já foi enviada: o cronômetro está encerrado.");
  }
  if (action === "start" && doc.settings.evaluation.mode === "sequential" && String(doc.currentProjectId ?? "") !== projectId) {
    throw new ConflictError("No modo um projeto por vez, só o cronômetro do projeto da vez pode correr.");
  }

  const user = await UserModel.findById(userId).select("name").lean().exec();
  const timer = await applyEvaluationTimerAction(filter, action, { userId, name: (user as { name?: string } | null)?.name ?? null });
  emitPresentationTimer(presentationId, { evaluationId, projectId, timer });
  return { evaluationId, projectId, timer };
};

/**
 * Para sozinho: ao trocar a vez no modo "um projeto por vez" (os projetos que saíram), ao enviar a avaliação
 * (`evaluationIds`) e ao encerrar a apresentação (todas). Emite o estado novo de cada cronômetro e também o devolve
 * (o envio responde com ele — a tela de quem enviou não depende do socket).
 */
export const pauseRunningPresentationTimers = async (
  presentationId: string,
  scope: { projectIds?: string[]; evaluationIds?: string[] } = {},
): Promise<Array<{ evaluationId: string; timer: EvaluationTimerView | null }>> => {
  const stopped = await stopRunningEvaluationTimers({
    presentationId: new Types.ObjectId(presentationId),
    ...(scope.projectIds ? { projectId: { $in: scope.projectIds.map((id) => new Types.ObjectId(id)) } } : {}),
    ...(scope.evaluationIds ? { _id: { $in: scope.evaluationIds.map((id) => new Types.ObjectId(id)) } } : {}),
  });
  return stopped.map(({ evaluationId, projectId, timer }) => {
    emitPresentationTimer(presentationId, { evaluationId, projectId, timer });
    return { evaluationId, timer };
  });
};
