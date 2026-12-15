import { Types } from "mongoose";
import { findDisciplines } from "@domains/disciplines/repositories/discipline.repository";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { resolveAwardWinners, type AwardWinnerSource } from "../helpers/awardWinners.helper";
import { AwardRepository, type AwardOwner, type AwardRow } from "../repositories/award.repository";
import { assertAwardRefsBelong, loadAwardCandidates, type AwardProjectRow } from "./awardCandidates.service";
import type { AwardInput } from "../dtos/award.dto";
import type { AwardIcon, AwardRuleType } from "../models/award.model.types";

export const MAX_AWARDS_PER_OWNER = 20;
export const AWARDS_LOCKED_CODE = "AWARDS_LOCKED_PUBLISHED";

export interface AwardWinnerDto {
  projectId: string;
  name: string;
  slug: string | null;
  image: string | null;
  source: AwardWinnerSource;
  /** Só para a gestão (ou com a nota pública ligada). */
  score: number | null;
}

export interface AwardDto {
  id: string;
  name: string;
  description: string | null;
  icon: AwardIcon;
  order: number;
  rule: { type: AwardRuleType; minPercentage: number | null; disciplineIds: string[] };
  includedProjectIds: string[];
  excludedProjectIds: string[];
  ruleMatchCount: number;
  winners: AwardWinnerDto[];
}

/** Projeto que pode ser premiado (seletor do formulário da gestão). */
export interface AwardCandidateDto {
  projectId: string;
  name: string;
  image: string | null;
  score: number | null;
  /** Mesma base da regra (nota mínima em percentual): a prévia do formulário bate com o servidor. */
  finalPercentage: number | null;
  disciplineIds: string[];
}

export interface AwardsListDto {
  published: boolean;
  /** Escala da nota do dono, para a UI digitar a nota mínima. */
  maxScore: number;
  items: AwardDto[];
  /** Só para a gestão (vazio para os demais): todos os projetos elegíveis, em ordem alfabética. */
  candidates: AwardCandidateDto[];
  /** Só para a gestão: disciplinas dos candidatos (filtro da regra). */
  disciplines: { id: string; name: string }[];
}

const toSelection = (award: AwardRow) => ({
  rule: {
    type: award.rule?.type ?? "manual",
    minPercentage: award.rule?.minPercentage ?? null,
    disciplineIds: (award.rule?.disciplineIds ?? []).map(String),
  },
  includedProjectIds: (award.includedProjectIds ?? []).map(String),
  excludedProjectIds: (award.excludedProjectIds ?? []).map(String),
});

export const toAwardDto = (award: AwardRow, rows: AwardProjectRow[], withScores = true): AwardDto => {
  const selection = toSelection(award);
  const { winners, ruleMatchCount } = resolveAwardWinners(selection, rows);
  return {
    id: String(award._id),
    name: award.name,
    description: award.description ?? null,
    icon: award.icon,
    order: award.order,
    ...selection,
    ruleMatchCount,
    winners: winners.map((w) => ({
      projectId: w.projectId,
      name: w.name,
      slug: w.slug,
      image: w.image,
      source: w.source,
      score: withScores ? w.score : null,
    })),
  };
};

/** Prêmios do dono com os vencedores resolvidos. Fonte única: tela, publicação, avisos e relatórios. */
export const resolveOwnerAwards = async (owner: AwardOwner, withScores = true) => {
  const [awards, candidates] = await Promise.all([AwardRepository.listByOwner(owner), loadAwardCandidates(owner)]);
  return {
    maxScore: candidates.maxScore,
    items: awards.map((award) => toAwardDto(award, candidates.rows, withScores)),
    candidates: candidates.rows,
  };
};

/** Pelo menos um prêmio com vencedor — basta para divulgar mesmo sem nenhuma nota. */
export const hasAwardWinners = async (owner: AwardOwner): Promise<boolean> => {
  if ((await AwardRepository.countByOwner(owner)) === 0) return false;
  const { items } = await resolveOwnerAwards(owner);
  return items.some((award) => award.winners.length > 0);
};

/**
 * Gestão vê tudo (regras, prévia provisória, notas). Os demais só depois de divulgado, só prêmios com vencedor
 * e sem nota (a nota pública é outra configuração).
 */
export const listAwardsService = async (
  owner: AwardOwner,
  access: { canManage: boolean; published: boolean },
): Promise<AwardsListDto> => {
  if (!access.canManage && !access.published) return { published: false, maxScore: 0, items: [], candidates: [], disciplines: [] };
  const { maxScore, items, candidates } = await resolveOwnerAwards(owner, access.canManage);
  if (!access.canManage) {
    const visible = items.filter((award) => award.winners.length > 0);
    return { published: access.published, maxScore, items: visible, candidates: [], disciplines: [] };
  }
  const disciplineIds = Array.from(new Set(candidates.flatMap((candidate) => candidate.disciplineIds)));
  const disciplines =
    disciplineIds.length === 0 ? [] : await findDisciplines({ ids: disciplineIds, limit: disciplineIds.length });
  return {
    published: access.published,
    maxScore,
    items,
    candidates: candidates.map(({ projectId, name, image, score, finalPercentage, disciplineIds }) => ({
      projectId,
      name,
      image,
      score,
      finalPercentage,
      disciplineIds,
    })),
    disciplines: disciplines.map((discipline) => ({ id: String(discipline._id), name: discipline.name })),
  };
};

const assertEditable = (published: boolean) => {
  if (published) {
    throw new ConflictError("Retire a divulgação dos resultados para editar a premiação.", AWARDS_LOCKED_CODE);
  }
};

const toPersisted = (input: AwardInput) => ({
  name: input.name,
  description: input.description,
  icon: input.icon,
  rule: {
    type: input.rule.type,
    minPercentage: input.rule.type === "minGrade" ? input.rule.minPercentage : null,
    disciplineIds: input.rule.type === "minGrade" ? input.rule.disciplineIds.map((id) => new Types.ObjectId(id)) : [],
  },
  includedProjectIds: input.includedProjectIds.map((id) => new Types.ObjectId(id)),
  // Excluir só faz sentido sobre o que a regra pega.
  excludedProjectIds:
    input.rule.type === "minGrade"
      ? input.excludedProjectIds.filter((id) => !input.includedProjectIds.includes(id)).map((id) => new Types.ObjectId(id))
      : [],
});

const validateRefs = (owner: AwardOwner, input: AwardInput) =>
  assertAwardRefsBelong(owner, {
    projectIds: [...input.includedProjectIds, ...input.excludedProjectIds],
    disciplineIds: input.rule.disciplineIds,
  });

const readOne = async (owner: AwardOwner, award: AwardRow): Promise<AwardDto> => {
  const candidates = await loadAwardCandidates(owner);
  return toAwardDto(award, candidates.rows);
};

export const createAwardService = async (owner: AwardOwner, input: AwardInput, uid: string, published: boolean) => {
  assertEditable(published);
  const count = await AwardRepository.countByOwner(owner);
  if (count >= MAX_AWARDS_PER_OWNER) throw new BadRequestError(`Limite de ${MAX_AWARDS_PER_OWNER} premiações.`);
  await validateRefs(owner, input);
  const created = await AwardRepository.create({
    ownerType: owner.type,
    ownerId: new Types.ObjectId(owner.id),
    order: count,
    createdBy: uid,
    updatedBy: null,
    ...toPersisted(input),
  });
  return readOne(owner, created.toObject() as AwardRow);
};

export const updateAwardService = async (
  owner: AwardOwner,
  awardId: string,
  input: AwardInput,
  uid: string,
  published: boolean,
) => {
  assertEditable(published);
  await validateRefs(owner, input);
  const updated = await AwardRepository.update(owner, awardId, { ...toPersisted(input), updatedBy: uid });
  if (!updated) throw new NotFoundError("Premiação não encontrada.");
  return readOne(owner, updated);
};

export const deleteAwardService = async (owner: AwardOwner, awardId: string, published: boolean) => {
  assertEditable(published);
  const { deletedCount } = await AwardRepository.delete(owner, awardId);
  if (!deletedCount) throw new NotFoundError("Premiação não encontrada.");
};

export const reorderAwardsService = async (owner: AwardOwner, ids: string[], published: boolean) => {
  assertEditable(published);
  await AwardRepository.reorder(owner, ids);
};
