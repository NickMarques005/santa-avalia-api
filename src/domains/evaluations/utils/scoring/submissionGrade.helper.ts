/**
 * Decide o que o envio grava em `finalGrade/finalPercentage/gradeSource`. Função pura sobre o formulário e
 * as respostas já mescladas — o servidor é a verdade: o cliente só manda nota no modo manual e, nos demais, ela é ignorada.
 */
import { BadRequestError } from "@utils/errors";
import type { IFormSection, IFormSettings } from "@domains/forms/models/form.model.types";
import type { EvaluationGradeSource, IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { calculateFormScore, isFormQuestion } from "./scoreCalculator";
import { gradeToPercentage, resolveGradeMode, resolveMaxScore, roundGrade } from "./gradeMode.helper";

export interface SubmissionGrade {
    finalGrade: number | null;
    finalPercentage: number | null;
    gradeSource: EvaluationGradeSource | null;
}

export interface SubmissionGradeForm {
    sections: IFormSection[];
    settings?: { evaluation?: Partial<IFormSettings["evaluation"]> | null } | null;
    scoring?: { maxScore?: number | null } | null;
}

const NO_GRADE: SubmissionGrade = { finalGrade: null, finalPercentage: null, gradeSource: null };

const questionTitles = (sections: IFormSection[], ids: string[]): string[] => {
    const wanted = new Set(ids);
    const titles: string[] = [];
    for (const section of sections) {
        for (const content of section.content) {
            if (isFormQuestion(content) && wanted.has(content.id)) titles.push(content.question);
        }
    }
    return titles;
};

export const resolveSubmissionGrade = (opts: {
    form: SubmissionGradeForm;
    answers: IEvaluationAnswer[];
    /** `finalGrade` mandado pelo cliente — só é lido no modo manual. */
    inputFinalGrade?: number;
}): SubmissionGrade => {
    const { form, answers, inputFinalGrade } = opts;
    const mode = resolveGradeMode(form.settings);
    const maxScore = resolveMaxScore(form);

    if (mode === "none") return NO_GRADE;

    if (mode === "manual") {
        if (inputFinalGrade === undefined) {
            throw new BadRequestError("Informe a nota final desta avaliação para enviá-la.", "FINAL_GRADE_REQUIRED", { maxScore });
        }
        if (!Number.isFinite(inputFinalGrade) || inputFinalGrade < 0 || inputFinalGrade > maxScore) {
            throw new BadRequestError(`A nota final deve estar entre 0 e ${maxScore}.`, "FINAL_GRADE_OUT_OF_RANGE", { maxScore });
        }
        const finalGrade = roundGrade(inputFinalGrade);
        return { finalGrade, finalPercentage: gradeToPercentage(finalGrade, maxScore), gradeSource: "manual" };
    }

    // calculated
    const score = calculateFormScore(form.sections, answers, maxScore);
    if (score.questionsPendingManualScore.length > 0) {
        const titles = questionTitles(form.sections, score.questionsPendingManualScore);
        throw new BadRequestError(
            `Existem ${score.questionsPendingManualScore.length} questão(ões) com pontuação manual sem rubrica/nota: ${titles.join(", ")}`,
            "MANUAL_SCORE_PENDING",
            { questionIds: score.questionsPendingManualScore },
        );
    }
    // Formulário pontuado mas sem nenhuma questão com peso: erro de configuração do organizador — não bloqueia o avaliador, só não gera nota.
    if (!score.gradable) return NO_GRADE;
    return { finalGrade: score.finalScore, finalPercentage: score.finalPercentage, gradeSource: "calculated" };
};

export type RescoreResult =
    | { ok: true; grade: SubmissionGrade }
    | { ok: false; code: "MANUAL_SCORE_PENDING"; questionIds: string[]; questionTitles: string[] };

/**
 * Renota uma avaliação JÁ ENVIADA contra o formulário revisado — sem o avaliador presente, então nunca lança:
 *  - calculada: recalcula pelas respostas guardadas; `notApplicableQuestionIds` saem da nota (renormalização). Questão
 *    manual sem pontos vira falha (a revisão não pode deixar nota pendente — o classificador já bloqueia esse caso);
 *  - manual: a nota digitada vale como percentual — muda só a escala (8/10 → 16/20);
 *  - sem nota: continua sem nota. O modo nunca muda numa revisão (o classificador bloqueia).
 */
export const rescoreSubmittedGrade = (opts: {
    form: SubmissionGradeForm;
    answers: IEvaluationAnswer[];
    notApplicableQuestionIds?: readonly string[];
    previousPercentage: number | null | undefined;
}): RescoreResult => {
    const { form, answers, notApplicableQuestionIds = [], previousPercentage } = opts;
    const mode = resolveGradeMode(form.settings);
    const maxScore = resolveMaxScore(form);

    if (mode === "none") return { ok: true, grade: NO_GRADE };
    if (mode === "manual") {
        if (typeof previousPercentage !== "number") return { ok: true, grade: NO_GRADE };
        const finalGrade = roundGrade((previousPercentage / 100) * maxScore);
        return { ok: true, grade: { finalGrade, finalPercentage: previousPercentage, gradeSource: "manual" } };
    }

    const score = calculateFormScore(form.sections, answers, maxScore, notApplicableQuestionIds);
    if (score.questionsPendingManualScore.length > 0) {
        return {
            ok: false,
            code: "MANUAL_SCORE_PENDING",
            questionIds: score.questionsPendingManualScore,
            questionTitles: questionTitles(form.sections, score.questionsPendingManualScore),
        };
    }
    if (!score.gradable) return { ok: true, grade: NO_GRADE };
    return { ok: true, grade: { finalGrade: score.finalScore, finalPercentage: score.finalPercentage, gradeSource: "calculated" } };
};
