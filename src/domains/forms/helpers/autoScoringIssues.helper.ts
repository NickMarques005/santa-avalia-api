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
