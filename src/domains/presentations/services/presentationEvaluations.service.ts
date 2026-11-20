import { Types } from "mongoose";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { UserModel } from "@domains/users/models/user.model";
import { PresentationProjectRepository } from "../repositories/presentation-project.repository";
import { PresentationRepository } from "../repositories/presentation.repository";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { ForbiddenError } from "@utils/errors";
import { toEvaluationTimerView } from "@domains/evaluations/utils/evaluationTimer.helper";
import { formPairKey, listOpenFormPairs } from "../helpers/presentationOpenForms.helper";
import type { IEvaluationTimer } from "@app-types/models/evaluation.model.types";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import {
  evaluatorKeyOf,
  externalEvaluatorNameOf,
  isExternalEvaluation,
  memberEvaluatorIdOf,
  type EvaluatorIdentityRow,
} from "@domains/evaluations/utils/evaluatorIdentity.helper";

const pairKey = (projectId: unknown, formId: unknown) => `${String(projectId)}:${String(formId)}`;

/**
 * Cria as avaliações da apresentação: UMA por avaliador DESIGNADO em cada par projeto×form (`formEvaluators`).
 * Par sem designação é aberto — não gera nada aqui; nasce quando alguém pega a vaga (claim).
 *
 * Apresentação não tem FormAssignment, mas `Evaluation.formAssignmentId` é obrigatório e único por
 * (formAssignmentId, evaluatorId). O par projeto×form ganha então um id de vínculo SINTÉTICO na 1ª
 * materialização, e as seguintes (avaliador designado/pego depois) reaproveitam o mesmo id — por isso
 * repetir é idempotente (o índice único descarta duplicatas) e o detalhe acha os avaliadores do mesmo par.
 */
export const materializePresentationEvaluations = async (
  presentationId: string,
  /** Só este par e estes avaliadores (designação/claim durante a apresentação); ausente = todas as designações. */
  scope?: { projectId: string; formId: string; evaluatorIds: string[] },
): Promise<{ createdCount: number }> => {
  const presentation = await PresentationRepository.findById(presentationId);
  if (!presentation) return { createdCount: 0 };

  const [projects, existing] = await Promise.all([
    PresentationProjectRepository.findAllByPresentation(presentationId),
    EvaluationModel.find({ presentationId }).select("projectId formId formAssignmentId").lean().exec(),
  ]);

  const linkIdByPair = new Map(existing.map((row) => [pairKey(row.projectId, row.formId), row.formAssignmentId]));
  const payloads = projects.flatMap((project) =>
    (project.formIds ?? []).flatMap((formId) => {
      if (scope && (String(project._id) !== scope.projectId || String(formId) !== scope.formId)) return [];
      const designated = (project.formEvaluators ?? []).find((entry) => String(entry.formId) === String(formId));
      const evaluatorIds = scope?.evaluatorIds ?? (designated?.evaluatorIds ?? []).map(String);
      if (evaluatorIds.length === 0) return [];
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

type EvaluationRow = EvaluatorIdentityRow & {
  _id: unknown;
  projectId: unknown;
  formId: unknown;
  status: string;
  timer?: IEvaluationTimer | null;
  finalGrade?: number | null;
  submittedAt?: Date | string | null;
  updatedAt?: Date | string | null;
};

const ROW_FIELDS = "projectId formId evaluatorId external invite status finalGrade submittedAt updatedAt timer";

const pageMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

/** Projetos na mesma ordem da lista (mais novo primeiro), com os forms e quem avalia cada um. */
const orderedProjects = async (presentationId: string) =>
  PresentationProjectModel.find({ presentationId: new Types.ObjectId(presentationId) })
    .sort({ createdAt: -1, _id: -1 })
    .select("_id formIds formEvaluators")
    .lean()
    .exec();

/** Pares projeto×form cuja vaga foi PEGA (não designada) — quem pegou pode desistir. */
const claimedPairsOf = (projects: Awaited<ReturnType<typeof orderedProjects>>) =>
  new Set(
    projects.flatMap((project) =>
      (project.formEvaluators ?? []).filter((entry) => entry.claimed).map((entry) => formPairKey(project._id, entry.formId)),
    ),
  );

/** Quem gerencia vê o andamento de todos; o participante vê só as próprias avaliações. Sem paginação. */
export const listPresentationEvaluationsService = async (uid: string, presentationId: string) => {
  const { userId, canManage } = await loadPresentationForActor(uid, presentationId, "view");

  const rows = await EvaluationModel.find({
    presentationId,
    discarded: { $ne: true },
    ...(canManage ? {} : { evaluatorId: new Types.ObjectId(userId) }),
  })
    .select(ROW_FIELDS)
    .lean()
    .exec();

  return toEvaluationItems(rows as EvaluationRow[], userId, canManage);
};

export type MyEvaluationsFilter = "all" | "todo" | "in_progress" | "completed";

const FILTER_STATUSES: Record<Exclude<MyEvaluationsFilter, "all">, string[]> = {
  todo: ["scheduled", "available", "overdue"],
  in_progress: ["in_progress"],
  completed: ["completed"],
};

export const parseMyEvaluationsFilter = (value: unknown): MyEvaluationsFilter =>
  value === "todo" || value === "in_progress" || value === "completed" ? value : "all";

/**
 * As avaliações do PRÓPRIO usuário, paginadas na ordem dos projetos e filtradas por situação.
 * `meta.counts` traz o total de cada filtro (os chips não somem na troca).
 */
export const listMyPresentationEvaluationsService = async (
  uid: string,
  presentationId: string,
  { page, limit, filter }: { page: number; limit: number; filter: MyEvaluationsFilter },
) => {
  const { userId } = await loadPresentationForActor(uid, presentationId, "view");
  const base = {
    presentationId: new Types.ObjectId(presentationId),
    discarded: { $ne: true },
    evaluatorId: new Types.ObjectId(userId),
  };
  const match = filter === "all" ? base : { ...base, status: { $in: FILTER_STATUSES[filter] } };

  const [projects, byStatus, total] = await Promise.all([
    orderedProjects(presentationId),
    EvaluationModel.aggregate<{ _id: string; n: number }>([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    EvaluationModel.countDocuments(match),
  ]);
  const projectIds = projects.map((project) => project._id);
  const rows = await EvaluationModel.aggregate<EvaluationRow>([
    { $match: match },
    { $addFields: { _order: { $indexOfArray: [projectIds, "$projectId"] } } },
    { $sort: { _order: 1, formId: 1, _id: 1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
  ]);

  const countOf = (statuses: string[]) =>
    byStatus.filter((row) => statuses.includes(row._id)).reduce((sum, row) => sum + row.n, 0);
  return {
    items: await toEvaluationItems(rows, userId, false, claimedPairsOf(projects)),
    meta: {
      ...pageMeta(page, limit, total),
      counts: {
        all: byStatus.reduce((sum, row) => sum + row.n, 0),
        todo: countOf(FILTER_STATUSES.todo),
        in_progress: countOf(FILTER_STATUSES.in_progress),
        completed: countOf(FILTER_STATUSES.completed),
      },
    },
  };
};

export type ProjectProgressSort = "order" | "least";

/**
 * Gestão: andamento paginado POR PROJETO. Cada item traz todas as avaliações do projeto (todos os forms), então um
 * projeto com vários formulários nunca se divide entre páginas. "least" = menor fração enviada primeiro.
 */
export const listPresentationProjectProgressService = async (
  uid: string,
  presentationId: string,
  { page, limit, sort }: { page: number; limit: number; sort: ProjectProgressSort },
) => {
  const { userId, canManage } = await loadPresentationForActor(uid, presentationId, "view");
  if (!canManage) throw new ForbiddenError("Só quem gerencia a apresentação acompanha o andamento por projeto.");

  const presentationOid = new Types.ObjectId(presentationId);
  const [orderedList, pairs, perProject] = await Promise.all([
    orderedProjects(presentationId),
    EvaluationModel.find({ presentationId: presentationOid, discarded: { $ne: true } }).select("projectId formId").lean().exec(),
    EvaluationModel.aggregate<{ _id: Types.ObjectId; total: number; submitted: number }>([
      { $match: { presentationId: presentationOid, discarded: { $ne: true } } },
      {
        $group: {
          _id: "$projectId",
          total: { $sum: 1 },
          submitted: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const countsById = new Map(perProject.map((row) => [String(row._id), row]));
  // Vínculo aberto sem avaliação ainda espera UMA (entra no total como pendente e aparece como "Aberto").
  const openPairs = listOpenFormPairs(orderedList, pairs);
  let projects = orderedList.map(({ _id }) => {
    const counts = countsById.get(String(_id));
    const openFormIds = openPairs.filter((pair) => pair.projectId === String(_id)).map((pair) => pair.formId);
    return {
      projectId: String(_id),
      total: (counts?.total ?? 0) + openFormIds.length,
      submitted: counts?.submitted ?? 0,
      openFormIds,
    };
  });
  if (sort === "least") {
    // Sem avaliação nenhuma vai para o fim (não há o que cobrar); sort estável mantém a ordem nos empates.
    const ratio = (p: { total: number; submitted: number }) => (p.total ? p.submitted / p.total : 2);
    projects = [...projects].sort((a, b) => ratio(a) - ratio(b));
  }

  const pageProjects = projects.slice((page - 1) * limit, page * limit);
  const rows = pageProjects.length
    ? await EvaluationModel.find({
        presentationId: presentationOid,
        discarded: { $ne: true },
        projectId: { $in: pageProjects.map((p) => new Types.ObjectId(p.projectId)) },
      })
        .select(ROW_FIELDS)
        .sort({ formId: 1, _id: 1 })
        .lean()
        .exec()
    : [];
  const items = await toEvaluationItems(rows as EvaluationRow[], userId, true, claimedPairsOf(orderedList));

  return {
    items: pageProjects.map((project) => ({
      ...project,
      evaluations: items.filter((item) => item.projectId === project.projectId),
    })),
    meta: {
      ...pageMeta(page, limit, projects.length),
      counts: {
        submitted: projects.reduce((sum, p) => sum + p.submitted, 0),
        total: projects.reduce((sum, p) => sum + p.total, 0),
      },
    },
  };
};

/** Formato de saída das avaliações (nomes/avatares dos avaliadores membros numa busca só). */
const toEvaluationItems = async (
  rows: EvaluationRow[],
  userId: string,
  canManage: boolean,
  claimedPairs: Set<string> = new Set(),
) => {
  const memberIds = [
    ...new Set(rows.map(memberEvaluatorIdOf).filter((id): id is string => id !== null)),
  ];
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
      timer: toEvaluationTimerView(row.timer),
      // Vaga pega num vínculo aberto (não designada): quem pegou pode desistir antes de enviar.
      claimed: claimedPairs.has(formPairKey(row.projectId, row.formId)),
    };
  });
};
