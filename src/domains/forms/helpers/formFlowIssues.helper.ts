/**
 * Lógica condicional incoerente de um formulário: condições que apontam para questão inexistente/posterior, operador que
 * não combina com o tipo da origem, valor de opção inexistente, "ir para a seção" que volta ou não existe.
 *
 * Módulo puro e sem imports: o código é o MESMO no front (`shared/lib/form-flow/formFlowIssues.ts`) e no backend (este
 * arquivo). O builder mostra os problemas ao editar, a publicação (front e servidor) os rejeita. Mantenha idêntico.
 */

export const MAX_FLOW_RULES_PER_SECTION = 20;

interface IssueCondition {
  questionId?: string;
  operator?: string;
  value?: unknown;
}
interface IssueGroup {
  match?: string;
  conditions?: IssueCondition[];
}
interface IssueAction {
  type?: string;
  sectionId?: string;
}
interface IssueContent {
  id: string;
  order: number;
  type: string;
  questionType?: string;
  question?: string;
  options?: { id: string }[];
  optionsConfig?: { allowOther?: boolean };
  conditional?: { visibleIf?: IssueGroup | IssueCondition[] };
}
export interface FlowIssueSection {
  id: string;
  order: number;
  title?: string;
  content: IssueContent[];
  flow?: { rules?: { when?: IssueGroup; then?: IssueAction }[]; default?: IssueAction };
}

const NUMERIC = ["number", "linear_scale", "rating"];
const CHOICE = ["multiple_choice", "dropdown", "checkboxes"];
const TEXTUAL = ["short_text", "long_text", "email"];
const OTHER_OPTION_ID = "__other__";

const OPERATORS_BY_KIND: Record<string, string[]> = {
  numeric: ["equals", "not_equals", "gt", "gte", "lt", "lte", "is_answered", "is_empty"],
  choice: ["equals", "not_equals", "contains", "not_contains", "is_answered", "is_empty"],
  textual: ["equals", "not_equals", "contains", "not_contains", "is_answered", "is_empty"],
  other: ["is_answered", "is_empty"],
};

const kindOf = (questionType?: string): string => {
  if (!questionType) return "other";
  if (NUMERIC.includes(questionType)) return "numeric";
  if (CHOICE.includes(questionType)) return "choice";
  if (TEXTUAL.includes(questionType)) return "textual";
  return "other";
};

/** O operador faz sentido para o tipo da pergunta de origem? (usado também para limpar condições ao trocar o tipo) */
export const isOperatorAllowedFor = (questionType: string | undefined, operator: string): boolean =>
  OPERATORS_BY_KIND[kindOf(questionType)].includes(operator);

const isPresenceOperator = (operator?: string): boolean => operator === "is_answered" || operator === "is_empty";

const hasValue = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

const toGroup = (rule: IssueGroup | IssueCondition[] | undefined): IssueGroup | undefined =>
  Array.isArray(rule) ? { match: "all", conditions: rule } : rule;

const questionLabel = (q: IssueContent): string => `"${q.question || "Pergunta sem título"}"`;

/** Problemas de uma condição (sem prefixo). `source` = questão de origem, quando ela é válida (existe e vem antes). */
function conditionIssues(condition: IssueCondition, source: IssueContent | undefined, reason: string | null): string[] {
  if (reason) return [reason];
  if (!source) return [];
  const operator = condition.operator ?? "";
  const kind = kindOf(source.questionType);
  if (!OPERATORS_BY_KIND[kind].includes(operator)) {
    return [`o operador "${operator}" não combina com o tipo da pergunta ${questionLabel(source)}.`];
  }
  if (isPresenceOperator(operator)) return [];
  if (!hasValue(condition.value)) return [`falta o valor de comparação com a pergunta ${questionLabel(source)}.`];
  if (kind === "choice") {
    const ids = (source.options ?? []).map((o) => o.id);
    if (source.optionsConfig?.allowOther) ids.push(OTHER_OPTION_ID);
    if (!ids.includes(String(condition.value))) return [`a opção escolhida não existe mais na pergunta ${questionLabel(source)}.`];
  } else if (kind === "numeric" && !Number.isFinite(Number(condition.value))) {
    return [`o valor de comparação com a pergunta ${questionLabel(source)} deve ser um número.`];
  }
  return [];
}

/** Lista de problemas já com o contexto (pergunta ou seção). Vazia = lógica coerente. */
export function collectFormFlowIssues(sections: FlowIssueSection[]): string[] {
  const ordered = [...sections].sort((a, b) => a.order - b.order);
  const issues: string[] = [];

  // Posição de cada questão no fluxo e a seção a que pertence.
  const questionPos = new Map<string, { index: number; sectionIndex: number; content: IssueContent }>();
  let index = 0;
  ordered.forEach((section, sectionIndex) => {
    [...section.content]
      .sort((a, b) => a.order - b.order)
      .forEach((content) => {
        if (content.type === "question") questionPos.set(content.id, { index: index++, sectionIndex, content });
      });
  });

  const resolveSource = (
    condition: IssueCondition,
    beforeIndex: number,
  ): { source?: IssueContent; reason: string | null } => {
    const found = condition.questionId ? questionPos.get(condition.questionId) : undefined;
    if (!found) return { reason: "a pergunta usada na condição não existe mais." };
    if (found.index >= beforeIndex) return { reason: `a pergunta ${questionLabel(found.content)} vem depois, não pode ser usada.` };
    return { source: found.content, reason: null };
  };

  ordered.forEach((section, sectionIndex) => {
    const sectionName = `"${section.title || `Seção ${sectionIndex + 1}`}"`;

    for (const content of section.content) {
      if (content.type !== "question") continue;
      const group = toGroup(content.conditional?.visibleIf);
      if (!group?.conditions?.length) continue;
      const own = questionPos.get(content.id)!;
      for (const condition of group.conditions) {
        const { source, reason } = resolveSource(condition, own.index);
        for (const issue of conditionIssues(condition, source, reason)) {
          issues.push(`${questionLabel(content)}: lógica condicional — ${issue}`);
        }
      }
    }

    const flow = section.flow;
    if (!flow) return;
    const rules = flow.rules ?? [];
    if (!flow.default?.type) issues.push(`Seção ${sectionName}: o fluxo está sem a ação padrão.`);
    if (rules.length > MAX_FLOW_RULES_PER_SECTION) {
      issues.push(`Seção ${sectionName}: no máximo ${MAX_FLOW_RULES_PER_SECTION} regras no fluxo.`);
    }

    // Regras do fim da seção veem todas as perguntas da própria seção (e anteriores).
    const sectionEnd = Math.max(-1, ...[...questionPos.values()].filter((q) => q.sectionIndex <= sectionIndex).map((q) => q.index)) + 1;

    const checkAction = (action: IssueAction | undefined) => {
      if (action?.type !== "goto") return;
      const targetIndex = ordered.findIndex((s) => s.id === action.sectionId);
      if (targetIndex < 0) issues.push(`Seção ${sectionName}: a seção de destino do fluxo não existe mais.`);
      else if (targetIndex <= sectionIndex) issues.push(`Seção ${sectionName}: o fluxo só pode ir para uma seção posterior.`);
    };

    checkAction(flow.default);
    rules.forEach((rule, ruleIndex) => {
      checkAction(rule.then);
      if (!rule.when?.conditions?.length) {
        issues.push(`Seção ${sectionName}: a regra ${ruleIndex + 1} do fluxo está sem condição.`);
        return;
      }
      for (const condition of rule.when.conditions) {
        const { source, reason } = resolveSource(condition, sectionEnd);
        for (const issue of conditionIssues(condition, source, reason)) {
          issues.push(`Seção ${sectionName}: regra ${ruleIndex + 1} do fluxo — ${issue}`);
        }
      }
    });
  });

  return issues;
}
