import { PresentationModel } from "../models/presentation.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { countOpenFormsByProject } from "./presentationOpenForms.helper";
import type {
  PresentationProjectStatus,
  PresentationStatus,
} from "@app-types/features/presentation/presentation.types";

export interface PresentationProjectStatusContext {
  status: PresentationStatus;
  sequential: boolean;
  currentProjectId: string | null;
  presentedProjectIds: Set<string>;
}

export interface PresentationProjectTally {
  total: number;
  completed: number;
  hasOngoing: boolean;
  /** "Não compareceu": fica fora do total (não é avaliação esperada). */
  noShow?: number;
}

/**
 * Situação do projeto na apresentação — mesma régua do evento (`resolveProjectStatus`), mais a vez do modo sequencial.
 * Rascunho: `scheduled`. Em andamento: `evaluated` (todas enviadas) vence; depois a vez (`presenting` → `presented`);
 * senão `in_progress` (alguma iniciada/enviada) ou `scheduled`. Encerrada: resultado definitivo — `evaluated`,
 * `incomplete` (parte enviada) ou `not_evaluated` (nenhuma). Todas "não compareceu" → `no_show`.
 */
export const resolvePresentationProjectStatus = (
  projectId: string,
  tally: PresentationProjectTally,
  ctx: PresentationProjectStatusContext,
): PresentationProjectStatus => {
  if (ctx.status === "draft") return "scheduled";
  // Todas as avaliações foram "não compareceu": o projeto não apresentou
  if (tally.total === 0 && (tally.noShow ?? 0) > 0) return "no_show";
  if (tally.total > 0 && tally.completed === tally.total) return "evaluated";
  if (ctx.status === "finished") return tally.completed > 0 ? "incomplete" : "not_evaluated";
  if (ctx.sequential && ctx.currentProjectId === projectId) return "presenting";
  if (ctx.sequential && ctx.presentedProjectIds.has(projectId)) return "presented";
  return tally.completed > 0 || tally.hasOngoing ? "in_progress" : "scheduled";
};

/** Lê a apresentação e as avaliações dela uma vez e devolve um resolvedor por projeto (listagens sem N consultas). */
export const loadPresentationProjectStatusResolver = async (
  presentationId: string,
): Promise<(projectId: string) => PresentationProjectStatus> => {
  const [presentation, evaluations, projects] = await Promise.all([
    PresentationModel.findById(presentationId)
      .select("status settings.evaluation.mode currentProjectId presentedProjectIds")
      .lean()
      .exec(),
    EvaluationModel.find({ presentationId, discarded: { $ne: true } }).select("projectId formId status").lean().exec(),
    PresentationProjectModel.find({ presentationId }).select("_id formIds formEvaluators").lean().exec(),
  ]);

  const tallies = new Map<string, PresentationProjectTally>();
  for (const evaluation of evaluations) {
    const key = String(evaluation.projectId);
    const tally = tallies.get(key) ?? { total: 0, completed: 0, hasOngoing: false };
    if (evaluation.status === "no_show") {
      tally.noShow = (tally.noShow ?? 0) + 1;
      tallies.set(key, tally);
      continue;
    }
    tally.total += 1;
    if (evaluation.status === "completed") tally.completed += 1;
    else if (evaluation.status === "in_progress") tally.hasOngoing = true;
    tallies.set(key, tally);
  }

  // Vínculo aberto sem avaliação ainda espera uma: conta no total (o projeto não fica "avaliado" sem ela).
  for (const [projectId, open] of countOpenFormsByProject(projects, evaluations)) {
    const tally = tallies.get(projectId) ?? { total: 0, completed: 0, hasOngoing: false };
    tally.total += open;
    tallies.set(projectId, tally);
  }

  const ctx: PresentationProjectStatusContext = {
    status: presentation?.status ?? "draft",
    sequential: presentation?.settings?.evaluation?.mode === "sequential",
    currentProjectId: presentation?.currentProjectId ? String(presentation.currentProjectId) : null,
    presentedProjectIds: new Set((presentation?.presentedProjectIds ?? []).map(String)),
  };
  const empty: PresentationProjectTally = { total: 0, completed: 0, hasOngoing: false };
  return (projectId) => resolvePresentationProjectStatus(projectId, tallies.get(projectId) ?? empty, ctx);
};
