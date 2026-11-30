import type { Types } from "mongoose";
import type { EditAccessBlock } from "@domains/evaluations/utils/evaluationEditAccess.helper";
import { PresentationModel } from "../models/presentation.model";

/** O mínimo da apresentação que a avaliação precisa para decidir acesso (e o cabeçalho da tela de avaliar). */
export interface PresentationEvaluationContext {
  _id: Types.ObjectId;
  name: string;
  status: "draft" | "in_progress" | "finished";
  isDeleted?: boolean;
  creatorId: Types.ObjectId;
  participants?: { userId: Types.ObjectId; canManage?: boolean }[];
  settings?: { evaluation?: { allowEditAfterSubmit?: boolean; mode?: "free" | "sequential" } };
  currentProjectId?: Types.ObjectId | null;
  presentedProjectIds?: Types.ObjectId[];
}

export type PresentationTurnState = Pick<PresentationEvaluationContext, "settings" | "currentProjectId" | "presentedProjectIds">;

/** Modo livre: tudo aberto. "Um por vez": só o projeto da vez e os que já tiveram vez. */
export const isPresentationProjectReleased = (presentation: PresentationTurnState, projectId: string) =>
  presentation.settings?.evaluation?.mode !== "sequential" ||
  String(presentation.currentProjectId ?? "") === projectId ||
  (presentation.presentedProjectIds ?? []).some((id) => String(id) === projectId);

export const getPresentationTurnBlock = (presentation: PresentationTurnState, projectId: string): EditAccessBlock | null =>
  isPresentationProjectReleased(presentation, projectId)
    ? null
    : {
        httpStatus: 409,
        code: "PRESENTATION_PROJECT_NOT_RELEASED",
        message: "Ainda não é a vez deste projeto — a avaliação abre quando a organização liberar a apresentação dele.",
      };

export const loadPresentationEvaluationContext = async (presentationId: unknown) =>
  (await PresentationModel.findById(presentationId)
    .select("name status isDeleted creatorId participants settings.evaluation currentProjectId presentedProjectIds")
    .lean()
    .exec()) as PresentationEvaluationContext | null;

/** "Revisar após enviar" (padrão ligado): a avaliação enviada aceita um novo envio enquanto a apresentação está em andamento. */
export const canRevisePresentationEvaluation = (
  presentation: PresentationEvaluationContext | null,
  evaluation: { status: string; discarded?: boolean | null; lockedAt?: unknown },
) =>
  !!presentation &&
  presentation.status === "in_progress" &&
  presentation.settings?.evaluation?.allowEditAfterSubmit !== false &&
  evaluation.status === "completed" &&
  !evaluation.discarded &&
  !evaluation.lockedAt;

export const isPresentationParticipant = (presentation: PresentationEvaluationContext, userId: string) =>
  String(presentation.creatorId) === userId || (presentation.participants ?? []).some((p) => String(p.userId) === userId);

/**
 * Guarda da apresentação para editar/enviar uma avaliação (mesmo papel da guarda de evento em
 * `resolveEvaluationEditBlock`, que recebe `event: null` para apresentação). Função PURA.
 * Só responde com a apresentação em andamento e enquanto o avaliador ainda participa dela.
 */
export const getPresentationEvaluationBlock = (
  presentation: PresentationEvaluationContext | null,
  evaluatorId: string,
  projectId: string,
): EditAccessBlock | null => {
  if (!presentation || presentation.isDeleted) {
    return { httpStatus: 409, code: "PRESENTATION_NOT_FOUND", message: "Esta apresentação não existe mais." };
  }
  if (presentation.status === "draft") {
    return {
      httpStatus: 409,
      code: "PRESENTATION_NOT_STARTED",
      message: "A apresentação ainda não começou — a avaliação abre quando ela for iniciada.",
      details: { presentationStatus: presentation.status },
    };
  }
  if (presentation.status === "finished") {
    return {
      httpStatus: 409,
      code: "PRESENTATION_FINISHED",
      message: "A apresentação foi encerrada — não é mais possível editar ou enviar avaliações.",
      details: { presentationStatus: presentation.status },
    };
  }
  if (!isPresentationParticipant(presentation, evaluatorId)) {
    return {
      httpStatus: 403,
      code: "EVALUATOR_NOT_PRESENTATION_MEMBER",
      message: "Você não participa mais desta apresentação — não é possível editar ou enviar avaliações.",
    };
  }
  return getPresentationTurnBlock(presentation, projectId);
};

/** Criador ou participante com "pode gerenciar". */
export const canManagePresentation = (presentation: Pick<PresentationEvaluationContext, "creatorId" | "participants">, userId: string) =>
  String(presentation.creatorId) === userId || (presentation.participants ?? []).some((p) => String(p.userId) === userId && !!p.canManage);
