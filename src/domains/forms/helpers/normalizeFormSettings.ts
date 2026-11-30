import { IFormSettings } from "@domains/forms/models/form.model.types";
import { BadRequestError, zodIssuesToFields } from "@utils/errors";
import { DEFAULT_FORM_SETTINGS } from "./defaultFormSettings";
import { FormSettingsSchema } from "../validations/form.settings.schema";

/**
 * Merge profundo controlado (mesmo padrão de normalizeEventSettings.ts):
 * - Se `src` tem undefined para uma propriedade, preservamos target.
 * - Arrays são substituídos (não mesclados).
 * - Objetos são profundamente mesclados.
 */
function mergeSettingsWithDefaults(target: any, src: any): any {
  if (src === undefined) return target;
  if (src === null) return src;
  if (Array.isArray(src)) return src.slice();
  if (typeof src !== "object") return src;
  const out = { ...(target ?? {}) };
  for (const key of Object.keys(src)) {
    const sv = src[key];
    const tv = (target ?? {})[key];
    if (sv === undefined) {
      out[key] = tv;
    } else if (sv === null) {
      out[key] = null;
    } else if (Array.isArray(sv)) {
      out[key] = sv.slice();
    } else if (typeof sv === "object") {
      out[key] = mergeSettingsWithDefaults(tv, sv);
    } else {
      out[key] = sv;
    }
  }
  return out;
}

/**
 * Valida e normaliza `settings` de Form.
 * - raw undefined/null => retorna `base` clonado (DEFAULT_FORM_SETTINGS na
 *   criação, settings atual do form na edição).
 * - raw presente: valida shape (parcial, em qualquer nível) com Zod e faz
 *   merge profundo sobre `base` — nunca persiste um documento com sub-objeto
 *   de settings faltando.
 * Lança BadRequestError se o shape for inválido.
 */
export function normalizeFormSettings(
  raw: unknown,
  base: IFormSettings = DEFAULT_FORM_SETTINGS,
): IFormSettings {
  if (raw === undefined || raw === null) {
    return JSON.parse(JSON.stringify(base)) as IFormSettings;
  }

  const parsed = FormSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestError("As configurações do formulário são inválidas.", "VALIDATION_ERROR", {
      fields: zodIssuesToFields(parsed.error.issues),
    });
  }

  const merged = mergeSettingsWithDefaults(JSON.parse(JSON.stringify(base)), parsed.data) as IFormSettings;
  rescaleAverageWithMaxScore(merged, base, parsed.data);
  assertAverageBelowMaxScore(merged);
  return merged;
}

const DEFAULT_MAX_SCORE = 10;
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * A média está na escala da nota (0–maxScore). Se só a nota máxima mudou, a média acompanha na mesma proporção
 * (ex.: 6 de 10 vira 60 de 100) — a regra vale mesmo quando o cliente manda só a escala.
 */
function rescaleAverageWithMaxScore(merged: IFormSettings, base: IFormSettings, patch: unknown): void {
  const patchEvaluation = (patch as { evaluation?: { maxScore?: unknown; averageScore?: unknown } } | null)?.evaluation;
  if (patchEvaluation?.maxScore === undefined || patchEvaluation.averageScore !== undefined) return;
  const evaluation = merged.evaluation;
  const previousMax = base.evaluation?.maxScore ?? DEFAULT_MAX_SCORE;
  if (!evaluation || typeof evaluation.averageScore !== "number" || !(previousMax > 0) || !evaluation.maxScore) return;
  evaluation.averageScore = round2((evaluation.averageScore * evaluation.maxScore) / previousMax);
}

/** Com a média ligada, ela é obrigatória e fica entre 0 e a nota máxima do formulário (exclusive dos dois lados). */
function assertAverageBelowMaxScore(settings: IFormSettings): void {
  const evaluation = settings.evaluation;
  if (!evaluation?.setAverageScore) return;
  if (typeof evaluation.averageScore !== "number" || !Number.isFinite(evaluation.averageScore)) {
    throw new BadRequestError("Informe a nota média ou desligue a opção \"Definir nota média\".", "VALIDATION_ERROR", {
      fields: [{ field: "evaluation.averageScore", message: "Informe a nota média." }],
    });
  }
  const maxScore = evaluation.maxScore ?? DEFAULT_MAX_SCORE;
  if (evaluation.averageScore <= 0 || evaluation.averageScore >= maxScore) {
    throw new BadRequestError(
      `A nota média precisa ser maior que 0 e menor que a nota máxima do formulário (${maxScore}).`,
      "VALIDATION_ERROR",
      { fields: [{ field: "evaluation.averageScore", message: "A média precisa ficar abaixo da nota máxima." }] },
    );
  }
}
