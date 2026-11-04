/**
 * Configuração incoerente/incompleta das regras de resposta de UMA questão (o que o autor configurou no builder).
 *
 * Módulo puro e sem imports: o código é o MESMO no front
 * (`shared/lib/validation/question-config-issues.ts`) e no backend (este arquivo). O builder mostra os problemas ao editar, a
 * publicação (front e servidor) os rejeita. Mantenha a lógica idêntica nos dois.
 */

export interface ConfigIssueQuestion {
  questionType?: string;
  question?: string;
  validation?: Record<string, any>;
  min?: number;
  max?: number;
  step?: number;
  scale?: { min?: number; max?: number; step?: number };
  options?: { id: string }[];
  optionsConfig?: { allowOther?: boolean };
  grid?: { rows: string[]; cols: string[] };
  activeFeatures?: string[];
}

const isValidRegex = (pattern: string): boolean => {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
};

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const textIssues = (v: Record<string, any>): string[] => {
  const issues: string[] = [];
  if (v.category === "text" && v.textOperator && v.textOperator !== "is_url" && !v.textValue) {
    issues.push("A validação de texto está sem o texto a verificar.");
  }
  if (v.category === "length") {
    if (!isNum(v.lengthValue)) issues.push("A validação de comprimento está sem o número de caracteres.");
    else if (v.lengthValue < 0 || !Number.isInteger(v.lengthValue)) {
      issues.push("O número de caracteres deve ser um inteiro igual ou maior que zero.");
    }
  }
  if (v.category === "regex") {
    if (!v.regexPattern) issues.push("A validação por expressão regular está sem o padrão.");
    else if (!isValidRegex(v.regexPattern)) issues.push("A expressão regular é inválida.");
  }
  return issues;
};

/** Lista de problemas (sem o título da questão). Vazia = configuração coerente. */
export function getValidationConfigIssues(question: ConfigIssueQuestion): string[] {
  const v = question.validation ?? {};
  const issues: string[] = [];

  switch (question.questionType) {
    case "short_text":
    case "long_text":
      issues.push(...textIssues(v));
      break;

    case "email":
      if (v.customRegex && !isValidRegex(v.customRegex)) issues.push("A expressão regular do e-mail é inválida.");
      break;

    case "number": {
      if (isNum(question.min) && isNum(question.max) && question.min > question.max) {
        issues.push("O valor mínimo é maior que o máximo.");
      }
      if (question.step !== undefined && question.step !== null && (!isNum(question.step) || question.step <= 0)) {
        issues.push("O passo deve ser maior que zero.");
      }
      break;
    }

    case "date":
      if (v.minDate && v.maxDate && String(v.minDate).slice(0, 10) > String(v.maxDate).slice(0, 10)) {
        issues.push("A data mínima é posterior à máxima.");
      }
      break;

    case "time":
      if (v.minTime && v.maxTime && String(v.minTime).slice(0, 5) > String(v.maxTime).slice(0, 5)) {
        issues.push("O horário mínimo é posterior ao máximo.");
      }
      break;

    case "checkboxes": {
      const { minSelections, maxSelections } = v;
      const optionCount = (question.options?.length ?? 0) + (question.optionsConfig?.allowOther ? 1 : 0);
      if (isNum(minSelections) && minSelections < 0) issues.push("O mínimo de seleções não pode ser negativo.");
      if (isNum(maxSelections) && maxSelections < 1) issues.push("O máximo de seleções deve ser pelo menos 1.");
      if (isNum(minSelections) && isNum(maxSelections) && minSelections > maxSelections) {
        issues.push("O mínimo de seleções é maior que o máximo.");
      }
      if (isNum(minSelections) && minSelections > optionCount) {
        issues.push("O mínimo de seleções é maior que o número de opções.");
      }
      break;
    }

    case "linear_scale":
      if (isNum(question.scale?.min) && isNum(question.scale?.max) && question.scale.min >= question.scale.max) {
        issues.push("O início da escala deve ser menor que o fim.");
      }
      if (question.scale?.step !== undefined && (!isNum(question.scale.step) || question.scale.step <= 0)) {
        issues.push("O passo da escala deve ser maior que zero.");
      }
      break;

    case "multiple_choice_grid":
    case "checkbox_grid": {
      const rows = question.grid?.rows.length ?? 0;
      const cols = question.grid?.cols.length ?? 0;
      if (v.requireAllRows && question.activeFeatures?.includes("limitOneResponsePerColumn") && rows > cols) {
        issues.push("Exigir todas as linhas com uma resposta por coluna é impossível: há mais linhas que colunas.");
      }
      break;
    }
  }

  return issues;
}

/** Problemas de todas as questões, já com o título: `"Pergunta": problema`. */
export function collectQuestionConfigIssues(questions: ConfigIssueQuestion[]): string[] {
  return questions.flatMap((question) =>
    getValidationConfigIssues(question).map((issue) => `"${question.question || "Pergunta sem título"}": ${issue}`),
  );
}
