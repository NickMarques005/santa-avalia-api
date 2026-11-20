import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { UserModel } from "@domains/users/models/user.model";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import { EvaluationModel } from "../models/evaluation.model";
import type { EvaluationTimerView } from "../utils/evaluationTimer.helper";
import { applyEvaluationTimerAction, stopRunningEvaluationTimers, TIMER_OPEN_STATUSES, type EvaluationTimerAction } from "./evaluationTimer.service";
import { emitEvaluationUpdate, fmt } from "./evaluation.service";

// Agendada (sessão ainda não começou) ainda não dá para avaliar — o cronômetro só corre quando dá para responder.
const STARTABLE_STATUSES = TIMER_OPEN_STATUSES.filter((status) => status !== "scheduled");

/**
 * Cronômetro de UMA avaliação de evento ("Tempo por avaliação"), na tela de avaliar. Iniciar/pausar/retomar: só o
 * próprio avaliador; zerar: quem gerencia avaliações. Só com o evento em andamento e a configuração ligada; avaliação
 * bloqueada não (re)começa. Estourar o tempo só sinaliza — segue contando o excedente, nada trava.
 */
export const controlEventEvaluationTimerService = async (
  event: AcademicEvent,
  uid: string,
  evaluationId: string,
  action: EvaluationTimerAction,
): Promise<{ evaluationId: string; timer: EvaluationTimerView | null }> => {
  if (!Types.ObjectId.isValid(evaluationId)) throw new BadRequestError("ID inválido.");
  if (event.status !== "in_progress") throw new ConflictError("O cronômetro só funciona com o evento em andamento.", "EVENT_NOT_IN_PROGRESS");
  if (!event.settings?.evaluation?.evaluationTimerMinutes) {
    throw new ConflictError("O tempo por avaliação está desligado nas configurações do evento.");
  }

  const filter = { _id: new Types.ObjectId(evaluationId), eventId: new Types.ObjectId(event.id), discarded: { $ne: true } };
  const evaluation = await EvaluationModel.findOne(filter).select("evaluatorId status lockedAt").lean().exec();
  if (!evaluation) throw new NotFoundError("Avaliação não encontrada.");

  const user = await UserModel.findOne({ uid }).select("_id name").lean().exec();
  if (!user) throw new ForbiddenError("Acesso negado.");
  const userId = String(user._id);

  if (action === "reset") {
    if (!checkEventPermission(event, uid, "canManageEvaluations")) {
      throw new ForbiddenError("Só quem gerencia as avaliações pode zerar o cronômetro.");
    }
  } else if (String(evaluation.evaluatorId ?? "") !== userId) {
    throw new ForbiddenError("Só o avaliador controla o cronômetro da própria avaliação.");
  }
  // Enviada/encerrada: o cronômetro fica ENCERRADO com o tempo usado — nada de retomar nem zerar.
  if (action !== "pause" && !TIMER_OPEN_STATUSES.includes(evaluation.status)) {
    throw new ConflictError("A avaliação já foi encerrada: o cronômetro também.");
  }
  if (action === "start") {
    if (evaluation.lockedAt) throw new ConflictError("A avaliação está bloqueada: o cronômetro volta quando ela for liberada.");
    if (!STARTABLE_STATUSES.includes(evaluation.status)) {
      throw new ConflictError("A sessão desta avaliação ainda não começou.");
    }
  }

  const timer = await applyEvaluationTimerAction(filter, action, { userId, name: (user as { name?: string }).name ?? null });
  await emitTimerChange(event.id, [evaluationId], uid);
  return { evaluationId, timer };
};

/** Room do evento (resumo com o cronômetro) + room pessoal do avaliador (tela de avaliar). */
const emitTimerChange = async (eventId: string, evaluationIds: string[], actorUid: string) => {
  const docs = await EvaluationModel.find({ _id: { $in: evaluationIds.map((id) => new Types.ObjectId(id)) } }).lean().exec();
  for (const doc of docs) emitEvaluationUpdate(eventId, "evaluation_timer_updated", String(doc._id), actorUid, fmt(doc));
};

/**
 * Para os cronômetros correndo das avaliações do evento que casam com `evaluationIds` (ou todas, sem ele). O que
 * define "pausado" × "encerrado" é o status da avaliação: bloqueio pausa; envio, encerramento e cancelamento encerram.
 * Best-effort: quem chama já gravou a mudança principal.
 */
export const stopEventEvaluationTimers = async (eventId: string, evaluationIds?: string[]) => {
  try {
    const stopped = await stopRunningEvaluationTimers({
      eventId: new Types.ObjectId(eventId),
      ...(evaluationIds ? { _id: { $in: evaluationIds.map((id) => new Types.ObjectId(id)) } } : {}),
    });
    if (stopped.length > 0) await emitTimerChange(eventId, stopped.map((row) => row.evaluationId), "system");
    return stopped;
  } catch (err) {
    console.error("(evaluation timer) Falha ao parar cronômetros do evento:", err);
    return [];
  }
};
