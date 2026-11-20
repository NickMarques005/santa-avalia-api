/**
 * Pergunta com pontuação automática de escolha/grade sem nenhum ponto nas opções/células: qualquer resposta valeria 0.
 * Mesma regra de `isAutoQuestionWithoutPoints` no front (`shared/lib/scoring/validation.ts`), que avisa no builder e
 * bloqueia a publicação; aqui o servidor rejeita a publicação. Só vale com scoring ligado e em seção com peso.
 */

type WeightLike = { enabled?: boolean; points?: number } | null | undefined;

interface AutoScoringIssueContent {
  type: string;
  questionType?: string;
  question?: string;
  weight?: { enabled?: boolean; scoringType?: string } | null;
  options?: { weight?: WeightLike }[];
  optionsConfig?: { allowOther?: boolean; otherWeight?: WeightLike } | null;
  gridWeights?: { enabled?: boolean; weights?: Record<string, number> } | null;
}

export interface AutoScoringIssueSection {
  weight?: { enabled?: boolean } | null;
  content: AutoScoringIssueContent[];
}

const CHOICE_TYPES = ["multiple_choice", "checkboxes", "dropdown"];
const GRID_TYPES = ["multiple_choice_grid", "checkbox_grid"];

const hasPoints = (weight: WeightLike) => !!weight?.enabled && (weight.points ?? 0) > 0;

function isAutoQuestionWithoutPoints(q: AutoScoringIssueContent): boolean {
  if (q.type !== "question" || !q.weight?.enabled || q.weight.scoringType !== "auto") return false;
  if (CHOICE_TYPES.includes(q.questionType ?? "")) {
    const otherHasPoints = !!q.optionsConfig?.allowOther && hasPoints(q.optionsConfig.otherWeight);
    return !otherHasPoints && !(q.options ?? []).some((opt) => hasPoints(opt.weight));
  }
  if (GRID_TYPES.includes(q.questionType ?? "")) {
    return !(q.gridWeights?.enabled && Object.values(q.gridWeights.weights ?? {}).some((pts) => pts > 0));
  }
  return false;
}

/** Títulos das perguntas automáticas sem pontos (seções com peso). */
export function collectAutoScoringIssues(sections: AutoScoringIssueSection[]): string[] {
  return sections
    .filter((section) => section.weight?.enabled)
    .flatMap((section) => section.content.filter(isAutoQuestionWithoutPoints))
    .map((q) => `"${q.question || "sem título"}"`);
}

// ─── distribuição dos pesos ───────────────────────────────────────────────────────────────────────────────────────

interface WeightDistributionSection {
  title?: string;
  weight?: { enabled?: boolean; percentage?: number; maxPoints?: number } | null;
  content: { type: string; question?: string; weight?: { enabled?: boolean; percentage?: number; maxPoints?: number } | null }[];
}

/** Folga de arredondamento: percentuais e pontos têm 2 casas, cada parcela pode errar 1 centavo. */
const closeTo = (value: number, target: number, parts: number) => Math.abs(value - target) <= 0.01 * Math.max(1, parts) + 1e-9;
const sum = (values: number[]) => values.reduce((acc, value) => acc + value, 0);

/**
 * Pesos que não fecham: perguntas pontuadas de cada seção somam 100% (e os pontos delas, os pontos da seção); seções com
 * peso somam 100% (e os pontos delas, a nota máxima); pergunta pontuada só em seção com peso; seção com peso precisa de
 * pergunta pontuada. Mesma regra que o builder mantém sozinho (`reconcileScoringAfterStructureChange`) e valida no front.
 */
export function collectWeightDistributionIssues(sections: WeightDistributionSection[], maxScore: number): string[] {
  const issues: string[] = [];
  const name = (section: WeightDistributionSection) => `"${section.title?.trim() || "Seção sem título"}"`;
  const weighted = sections.filter((section) => section.weight?.enabled);

  if (weighted.length > 0) {
    const percentages = weighted.map((section) => section.weight?.percentage ?? 0);
    if (!closeTo(sum(percentages), 100, weighted.length)) {
      issues.push(`os pesos das seções somam ${sum(percentages).toFixed(2)}% (precisam somar 100%).`);
    }
    const points = weighted.map((section) => section.weight?.maxPoints ?? 0);
    if (!closeTo(sum(points), maxScore, weighted.length)) {
      issues.push(`os pontos das seções somam ${sum(points).toFixed(2)} (a nota máxima é ${maxScore}).`);
    }
  }

  for (const section of sections) {
    const scored = section.content.filter((content) => content.type === "question" && content.weight?.enabled);
    if (!section.weight?.enabled) {
      if (scored.length > 0) issues.push(`a seção ${name(section)} tem perguntas pontuadas mas está sem peso.`);
      continue;
    }
    if (scored.length === 0) {
      issues.push(`a seção ${name(section)} tem peso mas nenhuma pergunta pontuada.`);
      continue;
    }
    const percentages = scored.map((question) => question.weight?.percentage ?? 0);
    if (!closeTo(sum(percentages), 100, scored.length)) {
      issues.push(`na seção ${name(section)}, os pesos das perguntas somam ${sum(percentages).toFixed(2)}% (precisam somar 100%).`);
    }
    const points = scored.map((question) => question.weight?.maxPoints ?? 0);
    if (!closeTo(sum(points), section.weight.maxPoints ?? 0, scored.length)) {
      issues.push(
        `na seção ${name(section)}, os pontos das perguntas somam ${sum(points).toFixed(2)} (a seção vale ${section.weight.maxPoints ?? 0}).`,
      );
    }
  }
  return issues;
}
