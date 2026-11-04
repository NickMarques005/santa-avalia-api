/**
 * Validação de UMA resposta contra a configuração da questão (limites, formato, opções, grids).
 *
 * Módulo puro e sem imports: o MESMO código vive no front (`shared/lib/validation/question-answer-validation.ts`)
 * e no backend (este arquivo) — o front bloqueia/mostra o erro ao responder, o servidor rejeita no submit.
 * Mantenha os dois idênticos.
 *
 * Regras:
 *  - resposta vazia nunca é validada aqui (obrigatoriedade é `isRequired`, checada à parte);
 *  - configuração inválida do autor (regex quebrada, min > max) NUNCA bloqueia quem responde — a regra é ignorada;
 *  - `signature` não tem regra de conteúdo; `file_upload` é uma lista de ids de anexos (a pertença de cada id à avaliação é checada no servidor).
 */

export interface AnswerValidatableQuestion {
  questionType?: string;
  validation?: Record<string, any>;
  min?: number;
  max?: number;
  scale?: { min?: number; max?: number; step?: number };
  options?: { id: string }[];
  optionsConfig?: { allowOther?: boolean };
  fileConfig?: { maxFiles?: number };
  grid?: { rows: string[]; cols: string[] };
  activeFeatures?: string[];
}

/**
 * Opção "Outro": a resposta continua sendo string (multiple_choice/dropdown) ou string[] (checkboxes), então
 * autosave, submit e progresso não mudam. "Outro" é gravado como `__other__:<texto livre>`; para a pontuação ele
 * vale como a opção virtual `__other__` (`toOptionId`), nunca como o texto.
 */
export const OTHER_OPTION_ID = "__other__";
export const OTHER_MAX_LENGTH = 200;
const OTHER_PREFIX = `${OTHER_OPTION_ID}:`;

export const isOtherValue = (value: unknown): value is string =>
  typeof value === "string" && (value === OTHER_OPTION_ID || value.startsWith(OTHER_PREFIX));
export const makeOtherValue = (text: string): string => `${OTHER_PREFIX}${text}`;
export const getOtherText = (value: string): string => value.slice(OTHER_PREFIX.length);
/** Id usado para casar a resposta com as opções (e seus pesos): "Outro" vira o id reservado, qualquer texto à parte. */
export const toOptionId = <T>(value: T): T | typeof OTHER_OPTION_ID => (isOtherValue(value) ? OTHER_OPTION_ID : value);

/**
 * Sem resposta: vazio, lista vazia, objeto sem chaves ou grid em que nenhuma linha foi respondida.
 */
export const isEmptyAnswer = (value: unknown): boolean => {
  if (value === undefined || value === null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") {
    const rows = Object.values(value as Record<string, unknown>);
    return rows.every(isEmptyAnswer);
  }
  return false;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}/;
const TIME_PATTERN = /^\d{2}:\d{2}/;

const compileRegex = (pattern: string | undefined, fullMatch: boolean): RegExp | null => {
  if (!pattern) return null;
  try {
    return new RegExp(fullMatch ? `^(?:${pattern})$` : pattern);
  } catch {
    return null;
  }
};

const plural = (n: number, singular: string, pluralForm: string) => (n === 1 ? singular : pluralForm);

const isUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const validateText = (value: string, v: Record<string, any>): string | null => {
  const text = value.trim();
  const custom = (fallback: string) => v.message || fallback;

  if (v.category === "text") {
    if (v.textOperator === "is_url" && !isUrl(text)) {
      return custom("O texto deve ser uma URL válida (ex: https://exemplo.com).");
    }
    if (v.textOperator === "contains" && v.textValue && !text.includes(v.textValue)) {
      return custom(`O texto deve conter "${v.textValue}".`);
    }
    if (v.textOperator === "not_contains" && v.textValue && text.includes(v.textValue)) {
      return custom(`O texto não deve conter "${v.textValue}".`);
    }
  }

  if (v.category === "length" && typeof v.lengthValue === "number") {
    if (v.lengthOperator === "min_chars" && text.length < v.lengthValue) {
      return custom(`O texto deve ter no mínimo ${v.lengthValue} ${plural(v.lengthValue, "caractere", "caracteres")}.`);
    }
    if (v.lengthOperator === "max_chars" && text.length > v.lengthValue) {
      return custom(`O texto deve ter no máximo ${v.lengthValue} ${plural(v.lengthValue, "caractere", "caracteres")}.`);
    }
  }

  if (v.category === "regex") {
    const partial = compileRegex(v.regexPattern, false);
    const full = compileRegex(v.regexPattern, true);
    if (v.regexOperator === "contains" && partial && !partial.test(text)) {
      return custom("O texto não contém o padrão esperado.");
    }
    if (v.regexOperator === "not_contains" && partial && partial.test(text)) {
      return custom("O texto contém um padrão não permitido.");
    }
    if (v.regexOperator === "matches" && full && !full.test(text)) {
      return custom("O texto não corresponde ao padrão esperado.");
    }
    if (v.regexOperator === "not_matches" && full && full.test(text)) {
      return custom("O texto não deve corresponder ao padrão.");
    }
  }

  return null;
};

const validateEmail = (value: string, v: Record<string, any> = {}): string | null => {
  const text = value.trim();
  if (!EMAIL_PATTERN.test(text)) return v.message || "Informe um e-mail válido.";
  const custom = compileRegex(v.customRegex, true);
  if (custom && !custom.test(text)) return v.message || "O e-mail não corresponde ao formato esperado.";
  return null;
};

const validateNumber = (value: unknown, q: AnswerValidatableQuestion): string | null => {
  const v = q.validation ?? {};
  if (typeof value !== "number" || !Number.isFinite(value)) return "Informe um número válido.";
  const min = typeof v.min === "number" ? v.min : q.min;
  const max = typeof v.max === "number" ? v.max : q.max;
  if (typeof min === "number" && value < min) return v.message || `O valor deve ser no mínimo ${min}.`;
  if (typeof max === "number" && value > max) return v.message || `O valor deve ser no máximo ${max}.`;
  return null;
};

const validateDate = (value: unknown, v: Record<string, any> = {}): string | null => {
  if (typeof value !== "string" || !ISO_DATE_PREFIX.test(value)) return null;
  const day = value.slice(0, 10);
  if (typeof v.minDate === "string" && ISO_DATE_PREFIX.test(v.minDate) && day < v.minDate.slice(0, 10)) {
    return v.message || `A data deve ser a partir de ${v.minDate.slice(0, 10).split("-").reverse().join("/")}.`;
  }
  if (typeof v.maxDate === "string" && ISO_DATE_PREFIX.test(v.maxDate) && day > v.maxDate.slice(0, 10)) {
    return v.message || `A data deve ser até ${v.maxDate.slice(0, 10).split("-").reverse().join("/")}.`;
  }
  return null;
};

const validateTime = (value: unknown, v: Record<string, any> = {}): string | null => {
  if (typeof value !== "string" || !TIME_PATTERN.test(value)) return null;
  const time = value.slice(0, 5);
  if (typeof v.minTime === "string" && TIME_PATTERN.test(v.minTime) && time < v.minTime.slice(0, 5)) {
    return v.message || `O horário deve ser a partir de ${v.minTime.slice(0, 5)}.`;
  }
  if (typeof v.maxTime === "string" && TIME_PATTERN.test(v.maxTime) && time > v.maxTime.slice(0, 5)) {
    return v.message || `O horário deve ser até ${v.maxTime.slice(0, 5)}.`;
  }
  return null;
};

const optionExists = (q: AnswerValidatableQuestion, id: unknown): boolean =>
  isOtherValue(id) ? !!q.optionsConfig?.allowOther : (q.options ?? []).some((option) => option.id === id);

/** Erro do texto de "Outro" (vazio ou longo demais) ou `null`. */
const validateOtherText = (value: unknown): string | null => {
  if (!isOtherValue(value)) return null;
  const text = getOtherText(value).trim();
  if (!text) return 'Descreva a opção "Outro".';
  if (text.length > OTHER_MAX_LENGTH) return `O texto de "Outro" deve ter no máximo ${OTHER_MAX_LENGTH} caracteres.`;
  return null;
};

const validateChoice = (value: unknown, q: AnswerValidatableQuestion): string | null =>
  optionExists(q, value) ? validateOtherText(value) : "A opção selecionada não existe mais.";

const validateCheckboxes = (value: unknown, q: AnswerValidatableQuestion): string | null => {
  const v = q.validation ?? {};
  if (!Array.isArray(value)) return "Resposta em formato inválido.";
  if (!value.every((id) => optionExists(q, id))) return "Há uma opção selecionada que não existe mais.";
  if (value.filter(isOtherValue).length > 1) return "Resposta em formato inválido.";
  const otherError = value.map(validateOtherText).find(Boolean);
  if (otherError) return otherError;
  const { minSelections, maxSelections } = v;
  if (typeof minSelections === "number" && value.length < minSelections) {
    return v.message || `Selecione no mínimo ${minSelections} ${plural(minSelections, "opção", "opções")}.`;
  }
  if (typeof maxSelections === "number" && value.length > maxSelections) {
    return v.message || `Selecione no máximo ${maxSelections} ${plural(maxSelections, "opção", "opções")}.`;
  }
  return null;
};

const validateFiles = (value: unknown, q: AnswerValidatableQuestion): string | null => {
  if (!Array.isArray(value) || !value.every((id) => typeof id === "string")) return "Resposta em formato inválido.";
  if (new Set(value).size !== value.length) return "Resposta em formato inválido.";
  const max = q.fileConfig?.maxFiles;
  if (typeof max === "number" && value.length > max) return `Envie no máximo ${max} ${plural(max, "arquivo", "arquivos")}.`;
  return null;
};

const validateScale = (value: unknown, q: AnswerValidatableQuestion): string | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Resposta em formato inválido.";
  const min = q.scale?.min ?? 1;
  const max = q.scale?.max ?? 5;
  const step = q.scale?.step || 1;
  const onStep = Math.abs((value - min) / step - Math.round((value - min) / step)) < 1e-9;
  if (value < min || value > max || !onStep) return `Escolha um valor entre ${min} e ${max}.`;
  return null;
};

const validateRating = (value: unknown, q: AnswerValidatableQuestion): string | null => {
  const max = q.scale?.max ?? 5;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    return `Escolha uma nota entre 1 e ${max}.`;
  }
  return null;
};

const cellColumn = (cellId: unknown): string | null =>
  typeof cellId === "string" && cellId.includes("-") ? cellId.split("-")[1] : null;

const validateGrid = (value: unknown, q: AnswerValidatableQuestion): string | null => {
  const v = q.validation ?? {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "Resposta em formato inválido.";
  const answers = value as Record<string, unknown>;
  const rowCount = q.grid?.rows.length ?? 0;

  if (v.requireAllRows) {
    for (let row = 0; row < rowCount; row++) {
      if (isEmptyAnswer(answers[row])) return v.message || "Responda todas as linhas.";
    }
  }

  if (q.activeFeatures?.includes("limitOneResponsePerColumn")) {
    const used = new Set<string>();
    for (const answer of Object.values(answers)) {
      for (const cell of Array.isArray(answer) ? answer : [answer]) {
        const column = cellColumn(cell);
        if (column === null) continue;
        if (used.has(column)) return v.message || "Cada coluna só pode ser escolhida em uma linha.";
        used.add(column);
      }
    }
  }

  return null;
};

/** Mensagem de erro da resposta (sem o título da questão) ou `null` se válida/vazia/sem regra. */
export function getAnswerValidationError(question: AnswerValidatableQuestion, answer: unknown): string | null {
  if (isEmptyAnswer(answer)) return null;

  switch (question.questionType) {
    case "short_text":
    case "long_text": {
      if (typeof answer !== "string") return "Resposta em formato inválido.";
      return question.validation ? validateText(answer, question.validation) : null;
    }
    case "email":
      return typeof answer === "string" ? validateEmail(answer, question.validation) : "Resposta em formato inválido.";
    case "number":
      return validateNumber(answer, question);
    case "date":
      return validateDate(answer, question.validation);
    case "time":
      return validateTime(answer, question.validation);
    case "multiple_choice":
    case "dropdown":
      return validateChoice(answer, question);
    case "checkboxes":
      return validateCheckboxes(answer, question);
    case "file_upload":
      return validateFiles(answer, question);
    case "linear_scale":
      return validateScale(answer, question);
    case "rating":
      return validateRating(answer, question);
    case "multiple_choice_grid":
    case "checkbox_grid":
      return validateGrid(answer, question);
    default:
      return null;
  }
}
