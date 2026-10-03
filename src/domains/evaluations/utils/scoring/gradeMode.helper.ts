/**
 * Nota final da avaliação (Fase 4a-2) — `finalGrade` tem 3 estados, derivados de 2 settings do formulário:
 *  - `calculated`: `scoringMode = "enabled"` — o servidor calcula pelo scoring;
 *  - `manual`: `scoringMode = "none"` + `requireManualFinalGrade` — o avaliador digita (0..maxScore) no envio;
 *  - `none` (padrão): ninguém produz nota ⇒ `finalGrade = null` (nunca 0 por ausência).
 * `requireManualFinalGrade` só vale com `scoringMode = "none"`: calculada e manual nunca coexistem no mesmo form.
 */
import type { IFormSettings } from "@app-types/models/form.model.types";

export type GradeMode = "calculated" | "manual" | "none";

/** Escala usada quando nem as settings nem o `scoring` do formulário trazem uma válida. */
export const DEFAULT_MAX_SCORE = 10;

type GradeSettingsLike = {
    evaluation?: Partial<Pick<IFormSettings["evaluation"], "scoringMode" | "requireManualFinalGrade" | "maxScore">> | null;
} | null;

export const resolveGradeMode = (settings: GradeSettingsLike | undefined): GradeMode => {
    const evaluation = settings?.evaluation;
    if (evaluation?.scoringMode === "enabled") return "calculated";
    if (evaluation?.requireManualFinalGrade === true) return "manual";
    return "none";
};

const isValidScale = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

/**
 * Escala única da nota: `settings.evaluation.maxScore` (é o que o front edita) ganha de `scoring.maxScore`
 * (legado, só sincronizado na validação/publicação) e, na falta de ambos, 10.
 */
export const resolveMaxScore = (form: { settings?: GradeSettingsLike; scoring?: { maxScore?: number | null } | null }): number => {
    const fromSettings = form.settings?.evaluation?.maxScore;
    if (isValidScale(fromSettings)) return fromSettings;
    const fromScoring = form.scoring?.maxScore;
    if (isValidScale(fromScoring)) return fromScoring;
    return DEFAULT_MAX_SCORE;
};

export const roundGrade = (value: number): number => Math.round(value * 100) / 100;

/** Percentual (0–100, 2 casas) de uma nota na escala dada — snapshot gravado no envio para a consolidação (R6). */
export const gradeToPercentage = (grade: number, maxScore: number): number => roundGrade((grade / maxScore) * 100);
