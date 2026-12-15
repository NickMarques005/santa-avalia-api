import { Types } from "mongoose";
import * as userRepo from "@domains/users/repositories/user.repository";
import { NotFoundError } from "@utils/errors";
import { listMyEvaluationsService } from "@domains/evaluations/services/evaluation.service";
import type { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { isPresentationCopyOutdated, type FormOriginState } from "../helpers/presentationFormSync.helper";
import { getPresentationResultsService } from "./presentationResults.service";
import { listAwardsService } from "@domains/awards/services/award.service";
import { listOpenPresentationFormsService } from "./presentationFormEvaluators.service";
import { findFormsForCountOutdatedForms, findFormsForCountOutdatedForms2, findPresentationForPresentationsHome, findPresentationProjectForPresentationsHome, findPresentationProjectsForCountOutdatedForms, findPresentationProjectsForReadinessOf, findPresentationsForPresentationsHome, findPresentationsForPresentationsHome2 } from "../repositories/presentationHome.repository";

// Mesmo recorte de "conteúdo" que o sync usa para decidir se a cópia ficou para trás da origem.
const ORIGIN_CONTENT_FIELDS = "title description header sections scoring settings.evaluation status isDeleted updatedAt";
const ACTIVE_LIMIT = 20;
const RECENT_LIMIT = 4;
const PENDING: EvaluationStatus[] = ["available", "in_progress"];

type ActionKind = "overdue" | "evaluate" | "claim" | "unassigned" | "outdated_forms" | "setup";
// Ordem de urgência da lista "Para você".
const ACTION_ORDER: ActionKind[] = ["overdue", "evaluate", "unassigned", "claim", "outdated_forms", "setup"];

export interface PresentationHomeAction {
  kind: ActionKind;
  presentationId: string;
  presentationName: string;
  count: number;
  evaluationId?: string | null;
}

const imageUrl = (image: { url?: string | null } | null | undefined) => image?.url ?? null;

const myEvaluations = (uid: string, presentationId: string, statuses: EvaluationStatus[], limit = 1) =>
  listMyEvaluationsService({ requesterUid: uid, presentationId, statuses, page: 1, limit });

/** Prontidão para começar (o mesmo que o start exige + alguém além do criador para avaliar). */
async function readinessOf(doc: any) {
  const projects = await findPresentationProjectsForReadinessOf(doc._id);
  return [
    { key: "projects" as const, ok: projects.length > 0 },
    { key: "forms" as const, ok: projects.length > 0 && projects.every((p) => (p.formIds ?? []).length > 0) },
    { key: "evaluators" as const, ok: (doc.participants ?? []).length > 1 },
  ];
}

/** Quantas cópias de formulário da apresentação ficaram atrás da versão da biblioteca. */
async function countOutdatedForms(presentationId: Types.ObjectId) {
  const projects = await findPresentationProjectsForCountOutdatedForms(presentationId);
  const copyIds = [...new Set(projects.flatMap((p) => (p.formIds ?? []).map(String)))];
  if (copyIds.length === 0) return 0;
  const copies = await findFormsForCountOutdatedForms(copyIds);
  const originIds = [...new Set(copies.map((c) => c.originFormId).filter(Boolean).map(String))];
  if (originIds.length === 0) return 0;
  const origins = await findFormsForCountOutdatedForms2(originIds, ORIGIN_CONTENT_FIELDS);
  const originById = new Map(origins.map((o) => [String(o._id), o as unknown as FormOriginState]));
  return copies.filter((c) => c.originFormId && isPresentationCopyOutdated(c as never, originById.get(String(c.originFormId))))
    .length;
}

/**
 * Seção "Apresentações" do Home: o que o usuário tem para fazer agora nas apresentações de que participa.
 * Ações pessoais (avaliar, vagas) para todos; ações de gestão só onde ele gerencia (criador, canManage ou admin
 * participante — o Home é pessoal, então só apresentações em que ele está).
 */
export async function getPresentationsHomeService(uid: string) {
  const user = await userRepo.findUserByUid(uid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  const userId = user._id as Types.ObjectId;
  const isAdmin = user.role === "administrador";
  const mine = { isDeleted: false, $or: [{ creatorId: userId }, { "participants.userId": userId }] };

  const [active, recentDocs, lastFinished] = await Promise.all([
    findPresentationsForPresentationsHome(mine, ACTIVE_LIMIT),
    findPresentationsForPresentationsHome2(mine, RECENT_LIMIT),
    findPresentationForPresentationsHome(mine),
  ]);

  const canManageOf = (doc: any) =>
    isAdmin ||
    String(doc.creatorId) === String(userId) ||
    !!doc.participants?.some((p: any) => String(p.userId) === String(userId) && p.canManage);

  const actions: PresentationHomeAction[] = [];
  const push = (doc: any, kind: ActionKind, count: number, evaluationId?: string | null) => {
    if (count > 0) actions.push({ kind, presentationId: String(doc._id), presentationName: doc.name, count, evaluationId });
  };

  const liveDocs = active.filter((d: any) => d.status === "in_progress");
  const draftDocs = active.filter((d: any) => d.status === "draft");

  const live = await Promise.all(
    liveDocs.map(async (doc: any) => {
      const id = String(doc._id);
      const canManage = canManageOf(doc);
      const [overdue, pending, open, currentProject, currentEval] = await Promise.all([
        myEvaluations(uid, id, ["overdue"]),
        myEvaluations(uid, id, PENDING),
        listOpenPresentationFormsService(uid, id, { page: 1, limit: 1 }),
        doc.currentProjectId
          ? findPresentationProjectForPresentationsHome(doc.currentProjectId)
          : null,
        doc.currentProjectId
          ? listMyEvaluationsService({
              requesterUid: uid,
              presentationId: id,
              projectId: String(doc.currentProjectId),
              statuses: [...PENDING, "overdue"],
              page: 1,
              limit: 1,
            })
          : null,
      ]);

      push(doc, "overdue", overdue.total, overdue.total === 1 ? overdue.items[0]?.id : null);
      push(doc, "evaluate", pending.total, pending.total === 1 ? pending.items[0]?.id : null);
      // Vínculo aberto: para quem gerencia é "sem avaliador"; para o participante, vaga para pegar.
      push(doc, canManage ? "unassigned" : "claim", open.meta.total);

      return {
        id,
        name: doc.name,
        image: imageUrl(doc.image),
        currentProject: currentProject ? { name: (currentProject as any).name, image: imageUrl((currentProject as any).image) } : null,
        presentedCount: (doc.presentedProjectIds ?? []).length,
        projectCount: (doc.projectIds ?? []).length,
        myPendingCount: overdue.total + pending.total,
        myCurrentEvaluationId: currentEval?.items[0]?.id ?? null,
        canManage,
        startedAt: doc.startedAt,
      };
    }),
  );
  // Mais urgente primeiro: quem tem pendência minha, depois a que começou antes.
  live.sort((a, b) => b.myPendingCount - a.myPendingCount || +new Date(a.startedAt) - +new Date(b.startedAt));

  const managedDrafts = draftDocs.filter(canManageOf);
  const draftChecks = await Promise.all(
    managedDrafts.map(async (doc: any) => ({
      doc,
      readiness: await readinessOf(doc),
      outdated: await countOutdatedForms(doc._id),
    })),
  );
  for (const { doc, readiness, outdated } of draftChecks) {
    push(doc, "outdated_forms", outdated);
    // Só cobra configuração de quem já marcou data: rascunho sem data ainda está sendo montado.
    if (doc.period?.startDate) push(doc, "setup", readiness.filter((r) => !r.ok).length > 0 ? 1 : 0);
  }
  actions.sort((a, b) => ACTION_ORDER.indexOf(a.kind) - ACTION_ORDER.indexOf(b.kind));

  // Próxima: rascunho com data futura mais próxima.
  const now = Date.now();
  // O filtro garante period.startDate; `any` porque o lean não estreita o tipo depois do filter.
  const nextDoc: any = draftDocs
    .filter((d: any) => d.period?.startDate && +new Date(d.period.startDate) >= now)
    .sort((a: any, b: any) => +new Date(a.period.startDate) - +new Date(b.period.startDate))[0];
  const upcoming = nextDoc
    ? {
        id: String(nextDoc._id),
        name: nextDoc.name,
        image: imageUrl(nextDoc.image),
        startDate: new Date(nextDoc.period.startDate).toISOString(),
        projectCount: (nextDoc.projectIds ?? []).length,
        participantCount: (nextDoc.participants ?? []).length,
        canManage: canManageOf(nextDoc),
        readiness: canManageOf(nextDoc)
          ? draftChecks.find((c) => String(c.doc._id) === String(nextDoc._id))?.readiness ?? (await readinessOf(nextDoc))
          : [],
      }
    : null;

  // Último resultado: a mesma regra de acesso da página de resultados (participante só depois de encerrada).
  let lastResult = null;
  if (lastFinished) {
    const { results } = await getPresentationResultsService(uid, String(lastFinished._id));
    lastResult = {
      id: String(lastFinished._id),
      name: lastFinished.name,
      finishedAt: results.finishedAt ?? new Date().toISOString(),
      average: results.summary.average,
      maxGrade: results.maxGrade,
      // Premiação (não pódio): gestão vê sempre; participante, depois de divulgada.
      awards: (
        await listAwardsService(
          { type: "presentation", id: String(lastFinished._id) },
          { canManage: canManageOf(lastFinished), published: !!lastFinished.awardsPublishedAt },
        )
      ).items
        .filter((award) => award.winners.length > 0)
        .map((award) => ({
          id: award.id,
          name: award.name,
          icon: award.icon,
          winners: award.winners.map((winner) => ({ projectId: winner.projectId, name: winner.name, image: winner.image })),
        })),
    };
  }

  const recent = recentDocs.map((doc: any) => ({
    id: String(doc._id),
    name: doc.name,
    image: imageUrl(doc.image),
    status: doc.status,
    period: doc.period
      ? {
          startDate: doc.period.startDate ? new Date(doc.period.startDate).toISOString() : null,
          endDate: doc.period.endDate ? new Date(doc.period.endDate).toISOString() : null,
        }
      : null,
    projectCount: (doc.projectIds ?? []).length,
    resultsAvailable: doc.status === "finished",
  }));

  return {
    live: live.map(({ startedAt: _startedAt, ...item }) => item),
    upcoming,
    actions,
    recent,
    lastResult,
  };
}
