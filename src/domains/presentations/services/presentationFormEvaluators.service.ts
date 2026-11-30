import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import { listOpenFormPairs } from "../helpers/presentationOpenForms.helper";
import { emitPresentationChanged } from "../helpers/presentationSocket.helper";
import { materializePresentationEvaluations } from "./presentationEvaluations.service";
import type { IPresentation } from "@domains/presentations/models/presentation.model.types";
import { existsEvaluationForClaimPresentationForm, findEvaluationForClaimPresentationForm, findEvaluationForReleasePresentationClaim, findEvaluationsForOpenPresentationForms, findEvaluationsForSetPresentationFormEvaluators, findPresentationProjectForPair, findPresentationProjectsForOpenPresentationForms, updatePresentationProjectForClaimPresentationForm, updatePresentationProjectForReleasePresentationClaim, updatePresentationProjectForSetPresentationFormEvaluators, updatePresentationProjectForSetPresentationFormEvaluators2 } from "../repositories/presentationFormEvaluators.repository";
import { deleteEvaluationForReleasePresentationClaim, deleteEvaluationsForSetPresentationFormEvaluators } from "../../evaluations/repositories/evaluation.repository";

/**
 * Quem avalia cada formulário do projeto. Regra da apresentação: o vínculo projeto×form normalmente é de UMA pessoa.
 *  - Designado: a gestão escolhe um ou mais participantes (cada um com a sua avaliação).
 *  - Aberto: ninguém designado — qualquer participante pode PEGAR a vaga (fica só dele; pode desistir antes de enviar).
 * Em andamento, adicionar avaliador é livre; tirar só quem ainda não começou (a avaliação dele é apagada).
 */

// A avaliação ainda não foi tocada: dá para apagar ao tirar o avaliador ou desistir da vaga.
const isUntouched = (evaluation: { status: string; answers?: unknown[]; submittedAt?: Date | null }) =>
  ["scheduled", "available", "overdue"].includes(evaluation.status) && !evaluation.answers?.length && !evaluation.submittedAt;

const participantIdsOf = (doc: IPresentation) =>
  new Set([String(doc.creatorId), ...(doc.participants ?? []).map((p) => String(p.userId))]);

const loadPair = async (presentationId: string, projectId: string, formId: string) => {
  if (!Types.ObjectId.isValid(projectId) || !Types.ObjectId.isValid(formId)) throw new BadRequestError("ID inválido.");
  const project = await findPresentationProjectForPair(projectId, presentationId);
  if (!project) throw new NotFoundError("Projeto não encontrado.");
  if (!(project.formIds ?? []).some((id) => String(id) === formId)) {
    throw new NotFoundError("Formulário não vinculado a este projeto.");
  }
  const entry = (project.formEvaluators ?? []).find((item) => String(item.formId) === formId) ?? null;
  return { project, entry };
};

const pairFilter = (presentationId: string, projectId: string, formId: string) => ({
  presentationId: new Types.ObjectId(presentationId),
  projectId: new Types.ObjectId(projectId),
  formId: new Types.ObjectId(formId),
  discarded: { $ne: true },
});

/** Gestão: define os avaliadores de um formulário no projeto (vazio = volta a ser aberto). Rascunho ou em andamento. */
export const setPresentationFormEvaluatorsService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  formId: string,
  evaluatorIds: string[],
) => {
  const { doc } = await loadPresentationForActor(uid, presentationId, "manage");
  if (doc.status === "finished") throw new ConflictError("A apresentação já foi encerrada.");
  const ids = [...new Set(evaluatorIds)];
  if (ids.some((id) => !Types.ObjectId.isValid(id))) throw new BadRequestError("evaluatorIds inválido.");
  const participants = participantIdsOf(doc as unknown as IPresentation);
  if (ids.some((id) => !participants.has(id))) throw new BadRequestError("Só participantes da apresentação podem avaliar.");

  await loadPair(presentationId, projectId, formId);
  const isLive = doc.status === "in_progress";

  if (isLive) {
    // Quem sai da lista perde a avaliação — só se ainda não começou (nada de apagar respostas).
    const existing = await findEvaluationsForSetPresentationFormEvaluators(pairFilter(presentationId, projectId, formId));
    const removed = existing.filter((row) => !ids.includes(String(row.evaluatorId)));
    if (removed.some((row) => !isUntouched(row))) {
      throw new ConflictError("Quem já começou ou enviou a avaliação não pode ser tirado deste formulário.");
    }
    if (removed.length) await deleteEvaluationsForSetPresentationFormEvaluators(removed);
  }

  const projectOid = new Types.ObjectId(projectId);
  const formOid = new Types.ObjectId(formId);
  await updatePresentationProjectForSetPresentationFormEvaluators(projectOid, formOid);
  if (ids.length) {
    await updatePresentationProjectForSetPresentationFormEvaluators2(projectOid, formOid, ids);
  }

  if (isLive) {
    if (ids.length) await materializePresentationEvaluations(presentationId, { projectId, formId, evaluatorIds: ids });
    emitPresentationChanged(presentationId, "evaluation");
  }
  return { projectId, formId, evaluatorIds: ids, claimed: false };
};

/**
 * Participante: pega um vínculo aberto para avaliar. Atômico — dois cliques ao mesmo tempo, só um leva. No modo "um
 * projeto por vez", só o da vez ou os que já se apresentaram. Devolve a avaliação criada (o front já abre a tela).
 */
export const claimPresentationFormService = async (uid: string, presentationId: string, projectId: string, formId: string) => {
  const { doc, userId } = await loadPresentationForActor(uid, presentationId, "view");
  if (doc.status !== "in_progress") throw new ConflictError("Só dá para pegar um formulário com a apresentação em andamento.");
  if (!participantIdsOf(doc as unknown as IPresentation).has(userId)) {
    throw new ForbiddenError("Só participantes da apresentação podem avaliar.");
  }
  const sequential = doc.settings?.evaluation?.mode === "sequential";
  const released =
    String(doc.currentProjectId ?? "") === projectId || (doc.presentedProjectIds ?? []).some((id) => String(id) === projectId);
  if (sequential && !released) throw new ConflictError("Ainda não é a vez deste projeto.");

  const { entry } = await loadPair(presentationId, projectId, formId);
  const occupied = entry || (await existsEvaluationForClaimPresentationForm(pairFilter(presentationId, projectId, formId)));
  if (occupied) throw new ConflictError("Este formulário já tem avaliador.");

  const formOid = new Types.ObjectId(formId);
  const { modifiedCount } = await updatePresentationProjectForClaimPresentationForm(projectId, formOid, userId);
  if (modifiedCount === 0) throw new ConflictError("Alguém pegou este formulário agora há pouco.");

  await materializePresentationEvaluations(presentationId, { projectId, formId, evaluatorIds: [userId] });
  const evaluation = await findEvaluationForClaimPresentationForm(pairFilter(presentationId, projectId, formId), userId);
  emitPresentationChanged(presentationId, "evaluation");
  return { evaluationId: evaluation ? String(evaluation._id) : null, projectId, formId };
};

/** Quem pegou a vaga desiste (antes de enviar): a avaliação é apagada e o vínculo volta a ser aberto. */
export const releasePresentationClaimService = async (uid: string, presentationId: string, evaluationId: string) => {
  if (!Types.ObjectId.isValid(evaluationId)) throw new BadRequestError("ID inválido.");
  const { doc, userId } = await loadPresentationForActor(uid, presentationId, "view");
  if (doc.status !== "in_progress") throw new ConflictError("A apresentação não está em andamento.");

  const evaluation = await findEvaluationForReleasePresentationClaim(evaluationId, presentationId);
  if (!evaluation) throw new NotFoundError("Avaliação não encontrada.");
  if (String(evaluation.evaluatorId ?? "") !== userId) throw new ForbiddenError("Só quem pegou o formulário pode desistir dele.");
  if (evaluation.status === "completed") throw new ConflictError("A avaliação já foi enviada.");

  const projectId = String(evaluation.projectId);
  const formId = String(evaluation.formId);
  const { entry } = await loadPair(presentationId, projectId, formId);
  if (!entry?.claimed) throw new ConflictError("Este formulário foi designado pela gestão — não dá para desistir dele.");

  await deleteEvaluationForReleasePresentationClaim(evaluation._id);
  await updatePresentationProjectForReleasePresentationClaim(projectId, formId);
  emitPresentationChanged(presentationId, "evaluation");
  return { projectId, formId };
};

/** Vínculos abertos (ninguém designado nem avaliando), paginados na ordem dos projetos — o "Disponíveis para avaliar". */
export const listOpenPresentationFormsService = async (
  uid: string,
  presentationId: string,
  { page, limit }: { page: number; limit: number },
) => {
  const { doc } = await loadPresentationForActor(uid, presentationId, "view");
  const presentationOid = new Types.ObjectId(presentationId);
  const [projects, evaluations] = await Promise.all([
    findPresentationProjectsForOpenPresentationForms(presentationOid),
    findEvaluationsForOpenPresentationForms(presentationOid),
  ]);

  const pairs = doc.status === "in_progress" ? listOpenFormPairs(projects, evaluations) : [];
  const total = pairs.length;
  const pagePairs = pairs.slice((page - 1) * limit, page * limit);
  return {
    items: pagePairs,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
};
