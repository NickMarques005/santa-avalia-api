import type { Types } from "mongoose";

export const AWARD_OWNER_TYPES = ["event", "presentation"] as const;
export type AwardOwnerType = (typeof AWARD_OWNER_TYPES)[number];

export const AWARD_ICONS = ["trophy", "medal", "star", "ribbon", "crown", "lightbulb"] as const;
export type AwardIcon = (typeof AWARD_ICONS)[number];

/** `manual` = só os projetos escolhidos à mão; `minGrade` = nota ≥ limite (+ disciplinas), com ajuste manual por cima. */
export const AWARD_RULE_TYPES = ["manual", "minGrade"] as const;
export type AwardRuleType = (typeof AWARD_RULE_TYPES)[number];

export interface IAwardRule {
  type: AwardRuleType;
  /** Limite em PERCENTUAL (0–100): trocar a escala de exibição não muda quem é premiado. */
  minPercentage: number | null;
  /** Vazio = qualquer disciplina. */
  disciplineIds: Types.ObjectId[];
}

/**
 * Premiação de um evento ou apresentação. Os vencedores NÃO são gravados: saem de
 * (regra − excluídos) ∪ incluídos na leitura (ver `resolveAwardWinners`).
 */
export interface IAward {
  ownerType: AwardOwnerType;
  ownerId: Types.ObjectId;
  name: string;
  description: string | null;
  icon: AwardIcon;
  order: number;
  rule: IAwardRule;
  includedProjectIds: Types.ObjectId[];
  excludedProjectIds: Types.ObjectId[];
  createdBy: string;
  updatedBy: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
