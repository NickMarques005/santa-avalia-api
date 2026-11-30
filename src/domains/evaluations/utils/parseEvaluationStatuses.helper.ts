import { BadRequestError } from "@utils/errors";
import { EVALUATION_STATUSES, type EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";

/**
 * `?statuses=available,overdue` → lista validada e deduplicada; qualquer nome desconhecido ⇒ 400 (não vira "todos"
 * em silêncio). `overdue` é derivado (não gravado) mas é filtro válido — ver `resolveStatusFilter`.
 */
export const parseEvaluationStatuses = (value: unknown): EvaluationStatus[] | undefined => {
    if (typeof value !== "string" || value.trim() === "") return undefined;
    const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0) return undefined;
    const invalid = parts.filter((part) => !(EVALUATION_STATUSES as readonly string[]).includes(part) && part !== "overdue");
    if (invalid.length > 0) throw new BadRequestError(`Status de avaliação inválido: ${invalid.join(", ")}.`);
    return Array.from(new Set(parts)) as EvaluationStatus[];
};
