import { Types } from "mongoose";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { UserModel } from "@domains/users/models/user.model";
import { PresentationProjectRepository } from "../repositories/presentation-project.repository";
import { PresentationRepository } from "../repositories/presentation.repository";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import {
  evaluatorKeyOf,
  externalEvaluatorNameOf,
  isExternalEvaluation,
  memberEvaluatorIdOf,
} from "@domains/evaluations/utils/evaluatorIdentity.helper";

const pairKey = (projectId: unknown, formId: unknown) => `${String(projectId)}:${String(formId)}`;

/**
 * Cria as avaliações da apresentação: cada participante avalia cada par projeto×form.
 *
 * Apresentação não tem FormAssignment, mas `Evaluation.formAssignmentId` é obrigatório e único por
 * (formAssignmentId, evaluatorId). O par projeto×form ganha então um id de vínculo SINTÉTICO na 1ª
 * materialização, e as seguintes (participante adicionado depois de iniciar) reaproveitam o mesmo id — por isso
 * repetir é idempotente (o índice único descarta duplicatas) e o detalhe acha os avaliadores do mesmo par.
 */
export const materializePresentationEvaluations = async (
  presentationId: string,
  /** Só estes avaliadores (participante novo); ausente = todos os participantes. */
  onlyEvaluatorIds?: string[],
): Promise<{ createdCount: number }> => {
  const presentation = await PresentationRepository.findById(presentationId);
  if (!presentation) return { createdCount: 0 };

  const evaluatorIds = onlyEvaluatorIds ?? (presentation.participants ?? []).map((p) => String(p.userId));
  const [projects, existing] = await Promise.all([
    PresentationProjectRepository.findAllByPresentation(presentationId),
    EvaluationModel.find({ presentationId }).select("projectId formId formAssignmentId").lean().exec(),
  ]);

  const linkIdByPair = new Map(existing.map((row) => [pairKey(row.projectId, row.formId), row.formAssignmentId]));
  const payloads = projects.flatMap((project) =>
    (project.formIds ?? []).flatMap((formId) => {
      const key = pairKey(project._id, formId);
      if (!linkIdByPair.has(key)) linkIdByPair.set(key, new Types.ObjectId());
      return evaluatorIds.map((evaluatorId) => ({
        contextType: "presentation" as const,
        presentationId: new Types.ObjectId(presentationId),
        eventId: null,
        projectId: project._id,
        formId,
        formAssignmentId: linkIdByPair.get(key),
        evaluatorId: new Types.ObjectId(evaluatorId),
        answers: [],
        status: "available" as const,
      }));
    }),
  );

  const created = await EvaluationsRepository.createManyEvaluations(payloads as never);
  return { createdCount: created.length };
};

/** Quem gerencia vê o andamento de todos; o participante vê só as próprias avaliações. */
export const listPresentationEvaluationsService = async (uid: string, presentationId: string) => {
  const { userId, canManage } = await loadPresentationForActor(uid, presentationId, "view");

  const rows = await EvaluationModel.find({
    presentationId,
    discarded: { $ne: true },
    ...(canManage ? {} : { evaluatorId: new Types.ObjectId(userId) }),
  })
    .select("projectId formId evaluatorId external invite status finalGrade submittedAt updatedAt")
    .lean()
    .exec();

  const memberIds = [...new Set(rows.map(memberEvaluatorIdOf).filter((id): id is string => id !== null))];
  const evaluators = await UserModel.find({ _id: { $in: memberIds } })
    .select("name avatar")
    .lean()
    .exec();
  const evaluatorById = new Map(evaluators.map((user) => [String(user._id), user]));

  return rows.map((row) => {
    const evaluator = row.evaluatorId
      ? (evaluatorById.get(String(row.evaluatorId)) as { name?: string; avatar?: string | null } | undefined)
      : undefined;
    const isMine = !!row.evaluatorId && String(row.evaluatorId) === userId;
    return {
      id: String(row._id),
      projectId: String(row.projectId),
      formId: String(row.formId),
      evaluator: {
        id: evaluatorKeyOf(row),
        name: externalEvaluatorNameOf(row) ?? evaluator?.name ?? "Avaliador",
        avatar: evaluator?.avatar ?? null,
        isExternal: isExternalEvaluation(row),
      },
      isMine,
      status: row.status,
      // A nota de outro avaliador só aparece para quem gerencia.
      finalGrade: isMine || canManage ? (row.finalGrade ?? null) : null,
      submittedAt: row.submittedAt ? new Date(row.submittedAt).toISOString() : null,
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    };
  });
};
