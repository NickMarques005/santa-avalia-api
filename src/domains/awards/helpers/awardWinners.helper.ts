import type { AwardRuleType } from "../models/award.model.types";

/** Projeto elegível do dono (evento: conjunto do resultado; apresentação: todos os projetos). */
export interface AwardCandidate {
  projectId: string;
  /** 0–100; `null` = sem nota (nunca entra pela regra). */
  finalPercentage: number | null;
  disciplineIds: string[];
}

export interface AwardSelection {
  rule: { type: AwardRuleType; minPercentage: number | null; disciplineIds: string[] };
  includedProjectIds: string[];
  excludedProjectIds: string[];
}

export type AwardWinnerSource = "rule" | "manual";

// Folga para a nota gravada com arredondamento (79,99999 ≥ 80).
const EPSILON = 1e-6;

export const matchesAwardRule = (rule: AwardSelection["rule"], candidate: AwardCandidate): boolean => {
  if (rule.type !== "minGrade" || rule.minPercentage === null || candidate.finalPercentage === null) return false;
  if (candidate.finalPercentage < rule.minPercentage - EPSILON) return false;
  if (rule.disciplineIds.length === 0) return true;
  return candidate.disciplineIds.some((id) => rule.disciplineIds.includes(id));
};

/**
 * Vencedores = (regra − excluídos) ∪ incluídos, na ordem dos candidatos. Id que não é candidato (apagado,
 * arquivado, fora do evento) some. `ruleMatchCount` conta quem a regra pegou antes das exclusões.
 */
export const resolveAwardWinners = <T extends AwardCandidate>(award: AwardSelection, candidates: T[]) => {
  const included = new Set(award.includedProjectIds);
  const excluded = new Set(award.excludedProjectIds);
  let ruleMatchCount = 0;
  const winners: (T & { source: AwardWinnerSource })[] = [];
  for (const candidate of candidates) {
    const matches = matchesAwardRule(award.rule, candidate);
    if (matches) ruleMatchCount += 1;
    if (included.has(candidate.projectId)) winners.push({ ...candidate, source: "manual" });
    else if (matches && !excluded.has(candidate.projectId)) winners.push({ ...candidate, source: "rule" });
  }
  return { winners, ruleMatchCount };
};
