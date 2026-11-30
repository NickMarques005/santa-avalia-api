import type { IFormQuestion } from "@domains/forms/models/form.model.types";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";

export const NO_ANSWER_TEXT = "(sem resposta)";

const isEmptyAnswer = (value: unknown): boolean => {
    if (value === null || value === undefined) return true;
    if (typeof value === "string") return value.trim() === "";
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === "object") return Object.keys(value as Record<string, unknown>).length === 0;
    return false;
};

export const SIGNATURE_TEXT = "Assinatura registrada";
export const IMAGE_TEXT = "Imagem anexada (não incluída no relatório)";
export const FILES_TEXT = "Arquivo(s) anexado(s)";

const TYPE_LABELS: Record<string, string> = {
    short_text: "Texto curto",
    long_text: "Texto longo",
    multiple_choice: "Múltipla escolha",
    checkboxes: "Caixas de seleção",
    dropdown: "Lista suspensa",
    linear_scale: "Escala linear",
    rating: "Avaliação (estrelas)",
    file_upload: "Envio de arquivo",
    date: "Data",
    time: "Hora",
    multiple_choice_grid: "Grade (escolha única)",
    checkbox_grid: "Grade (múltipla escolha)",
    signature: "Assinatura",
    email: "E-mail",
    number: "Número",
};

/** Rótulo pt-BR do tipo da questão (coluna "Tipo"). Tipo desconhecido vai como veio. */
export const questionTypeLabel = (type: string | undefined): string | null => (type ? (TYPE_LABELS[type] ?? type) : null);

type AnswerQuestion = Partial<Pick<IFormQuestion, "options" | "questionType" | "scale" | "grid">>;

const DATA_URI = /^data:[\w.+-]+\/[\w.+-]+[;,]/i;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

const isDataUri = (value: unknown): boolean => typeof value === "string" && DATA_URI.test(value.trim());

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** "7" numa escala 1–10 vira "7 de 10"; sem a configuração da escala, o número cru. */
const formatScale = (question: AnswerQuestion, value: number): string => {
    const scale = (question.scale ?? {}) as { min?: number; max?: number };
    const max = num(scale.max);
    if (max === null) return String(value);
    const min = num(scale.min);
    return `${value} de ${max}${min !== null && min !== 1 ? ` (escala ${min}–${max})` : ""}`;
};

const formatDate = (value: string): string => {
    const match = ISO_DATE.exec(value.trim());
    if (!match) return value;
    const [, year, month, day, hour, minute] = match;
    return `${day}/${month}/${year}${hour ? ` ${hour}:${minute}` : ""}`;
};

/** Arquivo anexado: o FileList do navegador não é serializável — chega vazio, como lista de nomes ou de URLs. */
const formatFiles = (answer: unknown): string => {
    const items = (Array.isArray(answer) ? answer : [answer]).filter((item) => item !== null && item !== undefined && item !== "");
    const names = items
        .map((item) => (typeof item === "string" ? (isDataUri(item) ? null : item.split("/").pop()?.split("?")[0] || null) : null))
        .filter((name): name is string => Boolean(name));
    if (names.length > 0) return names.join("; ");
    return items.length > 0 ? `${FILES_TEXT}${items.length > 1 ? ` (${items.length})` : ""}` : NO_ANSWER_TEXT;
};

/**
 * Resposta do avaliador em texto legível, por tipo de questão: escolha guarda o ID da opção (sai o rótulo), escala e
 * estrelas saem como "7 de 10", data como dd/mm/aaaa, grade como "linha: coluna", assinatura/imagem/arquivo nunca
 * despejam o conteúdo (data URI base64) — viram um texto curto. Tipo desconhecido cai no texto cru, nunca em
 * `JSON.stringify` de objeto aninhado: o leitor é um professor, não um desenvolvedor.
 */
export const formatAnswer = (question: AnswerQuestion, answer: IEvaluationAnswer["answer"]): string => {
    if (isEmptyAnswer(answer)) return NO_ANSWER_TEXT;

    const type = question.questionType;
    if (type === "signature") return typeof answer === "string" ? SIGNATURE_TEXT : NO_ANSWER_TEXT;
    if (type === "file_upload") return formatFiles(answer);

    const optionLabel = (id: string): string => question.options?.find((option) => option.id === id)?.label ?? id;
    const text = (value: string): string => (isDataUri(value) ? IMAGE_TEXT : value);

    if (typeof answer === "boolean") return answer ? "Sim" : "Não";
    if (typeof answer === "number") return type === "linear_scale" || type === "rating" ? formatScale(question, answer) : String(answer);
    if (typeof answer === "string") {
        if (isDataUri(answer)) return IMAGE_TEXT;
        if (type === "date") return formatDate(answer);
        if ((type === "linear_scale" || type === "rating") && answer.trim() !== "" && Number.isFinite(Number(answer))) return formatScale(question, Number(answer));
        return optionLabel(answer);
    }
    if (Array.isArray(answer)) return answer.map((item) => text(optionLabel(String(item)))).join("; ");

    if (typeof answer === "object") {
        return Object.entries(answer as Record<string, string | string[]>)
            .map(([row, columns]) => `${row}: ${Array.isArray(columns) ? columns.map(text).join(", ") : text(String(columns))}`)
            .join("; ");
    }
    return String(answer);
};
