import { PresentationRepository } from "@domains/presentations/repositories/presentation.repository";
import { gradeScaleOf } from "@domains/presentations/helpers/presentationFormGrades.helper";
import { loadPresentationResults } from "@domains/presentations/services/presentationResults.service";
import { getEventResultsService } from "@domains/evaluations/services/consolidation.service";
import { NotFoundError, BadRequestError } from "@utils/errors";
import type { AwardCandidate } from "../helpers/awardWinners.helper";
import type { AwardOwner } from "../repositories/award.repository";
import { countOwnerDisciplines, countOwnerProjects, findEventProjectRefs } from "../repositories/awardRefs.repository";

const DEFAULT_MAX_SCORE = 10;

export interface AwardProjectRow extends AwardCandidate {
  name: string;
  slug: string | null;
  image: string | null;
  /** Nota na escala do dono; `null` = sem nota. */
  score: number | null;
}

export interface AwardCandidates {
  /** Escala da nota do dono (evento: escala do resultado; apresentação: `grading.maxGrade`). */
  maxScore: number;
  rows: AwardProjectRow[];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "pt-BR");

/** Evento: o mesmo conjunto do resultado (publicados + retirados com nota válida), com a nota recalculada se defasada. */
const loadEventCandidates = async (eventId: string): Promise<AwardCandidates> => {
  const results = await getEventResultsService(eventId);
  const projects = await findEventProjectRefs(results.items.map((item) => item.projectId));
  const docs = new Map(projects.map((p) => [String(p._id), p]));
  return {
    maxScore: results.items[0]?.displayMaxScore ?? DEFAULT_MAX_SCORE,
    rows: results.items
      .map((item) => ({
        projectId: item.projectId,
        name: item.projectName,
        slug: docs.get(item.projectId)?.slug ?? null,
        image: item.projectImage,
        score: item.displayScore,
        finalPercentage: item.finalPercentage,
        disciplineIds: (docs.get(item.projectId)?.disciplineIds ?? []).map(String),
      }))
      .sort(byName),
  };
};

/** Apresentação: todos os projetos; "não apresentou" fica sem nota e só entra se incluído à mão. */
const loadPresentationCandidates = async (presentationId: string): Promise<AwardCandidates> => {
  const doc = await PresentationRepository.findById(presentationId);
  if (!doc) throw new NotFoundError("Apresentação não encontrada.");
  const { maxGrade } = gradeScaleOf(doc.settings);
  const { projects, projectDocs } = await loadPresentationResults(presentationId, doc.settings);
  const disciplines = new Map(projectDocs.map((p) => [String(p._id), (p.disciplineIds ?? []).map(String)]));
  return {
    maxScore: maxGrade,
    rows: projects
      .map((p) => ({
        projectId: p.projectId,
        name: p.name,
        slug: null,
        image: p.image,
        score: p.grade,
        finalPercentage: p.grade === null ? null : (p.grade / maxGrade) * 100,
        disciplineIds: disciplines.get(p.projectId) ?? [],
      }))
      .sort(byName),
  };
};

export const loadAwardCandidates = (owner: AwardOwner): Promise<AwardCandidates> =>
  owner.type === "event" ? loadEventCandidates(owner.id) : loadPresentationCandidates(owner.id);

/** Projetos e disciplinas citados no prêmio precisam ser do mesmo dono. */
export const assertAwardRefsBelong = async (
  owner: AwardOwner,
  refs: { projectIds: string[]; disciplineIds: string[] },
): Promise<void> => {
  const projectIds = [...new Set(refs.projectIds)];
  const disciplineIds = [...new Set(refs.disciplineIds)];
  const [projects, disciplines] = await Promise.all([
    projectIds.length === 0 ? 0 : countOwnerProjects(owner, projectIds),
    disciplineIds.length === 0 ? 0 : countOwnerDisciplines(owner, disciplineIds),
  ]);
  if (projects !== projectIds.length) throw new BadRequestError("Há projetos que não pertencem a este evento.");
  if (disciplines !== disciplineIds.length) throw new BadRequestError("Há disciplinas que não pertencem a este evento.");
};
