import { BadRequestError } from "@utils/errors";
import { EVALUATION_STATUSES, type EvaluationStatus } from "@app-types/models/evaluation.model.types";

/** `?statuses=available,in_progress` → lista validada e deduplicada; qualquer nome desconhecido ⇒ 400 (não vira "todos" em silêncio). */
export const parseEvaluationStatuses = (value: unknown): EvaluationStatus[] | undefined => {
    if (typeof value !== "string" || value.trim() === "") return undefined;
    const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0) return undefined;
    const invalid = parts.filter((part) => !(EVALUATION_STATUSES as readonly string[]).includes(part));
    if (invalid.length > 0) throw new BadRequestError(`Status de avaliação inválido: ${invalid.join(", ")}.`);
    return Array.from(new Set(parts)) as EvaluationStatus[];
};
