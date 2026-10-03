/**
 * Orquestração de cálculo de nota — porte de
 * `useAppFormScoringCalculations.ts` (calculateQuestionScore ->
 * calculateSectionScore -> calculateFormScore) do frontend, adaptado pra
 * rodar no servidor a partir de `Form.sections` + `Evaluation.answers`
 * (RDN Tarefa 4, seção 4.0/4.1). Roda sempre no submit — nunca confia em
 * nota calculada pelo cliente.
 */
import {
    IFormContent,
    IFormQuestion,
    IFormSection,
} from "@app-types/models/form.model.types";
import { IEvaluationAnswer, IQuestionScoringData, IRubricResponseData, QuestionResponseValue } from "@app-types/models/evaluation.model.types";
import {
    calculateCheckboxesPoints,
    calculateCheckboxGridPoints,
    calculateDropdownPoints,
    calculateGridPoints,
    calculateLinearScalePoints,
    calculateMultipleChoicePoints,
    calculateRatingPoints,
} from "./autoScoring.calculations";
import { DEFAULT_MAX_SCORE, roundGrade } from "./gradeMode.helper";

export const isFormQuestion = (content: IFormContent): content is IFormQuestion => content.type === "question";

export interface QuestionScoreResult {
    questionId: string;
    sectionId: string;
    scoringType: "auto" | "manual" | "none";
    earnedPoints: number;
    maxPoints: number;
    percentage: number;
    isAnswered: boolean;
    requiresManualReview: boolean;
    rubricResponse?: IRubricResponseData;
}

export interface SectionScoreResult {
    sectionId: string;
    sectionTitle?: string;
    earnedPoints: number;
    maxPoints: number;
    percentage: number;
    questionsScore: QuestionScoreResult[];
}

export interface FormScoreResult {
    totalEarnedPoints: number;
    totalMaxPoints: number;
    finalScore: number;
    finalPercentage: number;
    sectionsScore: SectionScoreResult[];
    answeredQuestions: number;
    totalQuestions: number;
    questionsNeedingReview: number;
    /**
     * O formulário tem pontuação possível (`totalMaxPoints > 0`). `false` ⇒ não há nota a calcular: o chamador grava
     * `null`, nunca o 0 que `finalScore` carrega (um 0 de ausência contaminaria média, ranking e outlier).
     */
    gradable: boolean;
    /** Questões de peso MANUAL já RESPONDIDAS mas sem rubrica/nota manual — a nota sairia subestimada; bloqueiam o envio. */
    questionsPendingManualScore: string[];
}

export const isAnsweredValue = (value: QuestionResponseValue): boolean =>
    value !== undefined && value !== null && value !== "";

/**
 * Calcula pontuação de UMA questão. Espelha exatamente a lógica do
 * frontend, inclusive o comportamento de "manual sem rubrica selecionada
 * ainda = precisa revisão" (`requiresManualReview`) — usado pelo submit
 * (4.1) para decidir se o formulário pode ser considerado `completed` sem
 * exigir seleção de rubrica em toda questão manual.
 */
export function calculateQuestionScore(
    question: IFormQuestion,
    sectionId: string,
    answer: QuestionResponseValue,
    scoringData?: IQuestionScoringData,
): QuestionScoreResult {
    const { id: questionId, weight } = question;

    if (!weight?.enabled) {
        return {
            questionId,
            sectionId,
            scoringType: "none",
            earnedPoints: 0,
            maxPoints: 0,
            percentage: 0,
            isAnswered: false,
            requiresManualReview: false,
        };
    }

    const scoringType = weight.scoringType;
    const maxPoints = weight.maxPoints;
    const isAnswered = isAnsweredValue(answer);

    if (!isAnswered) {
        return {
            questionId,
            sectionId,
            scoringType,
            earnedPoints: 0,
            maxPoints,
            percentage: 0,
            isAnswered: false,
            requiresManualReview: scoringType === "manual",
        };
    }

    let earnedPoints = 0;
    let requiresManualReview = false;

    switch (scoringType) {
        case "auto": {
            switch (question.questionType) {
                case "linear_scale":
                    if (question.scale && typeof answer === "number") {
                        const scale = question.scale as { min: number; max: number };
                        earnedPoints = calculateLinearScalePoints(answer, scale.min, scale.max, maxPoints);
                    }
                    break;
                case "rating":
                    if (question.scale && typeof answer === "number") {
                        const scale = question.scale as { max: number };
                        earnedPoints = calculateRatingPoints(answer, scale.max, maxPoints);
                    }
                    break;
                case "multiple_choice":
                    if (typeof answer === "string" && question.options) {
                        earnedPoints = calculateMultipleChoicePoints(answer, question.options);
                    }
                    break;
                case "checkboxes":
                    if (Array.isArray(answer) && question.options) {
                        earnedPoints = calculateCheckboxesPoints(answer as string[], question.options, maxPoints, "capped");
                    }
                    break;
                case "dropdown":
                    if (typeof answer === "string" && question.options) {
                        earnedPoints = calculateDropdownPoints(answer, question.options);
                    }
                    break;
                case "multiple_choice_grid":
                    if (typeof answer === "object" && question.gridWeights) {
                        earnedPoints = calculateGridPoints(answer as Record<string, string>, question.gridWeights.weights);
                    }
                    break;
                case "checkbox_grid":
                    if (typeof answer === "object" && question.gridWeights) {
                        earnedPoints = calculateCheckboxGridPoints(
                            answer as Record<string, string[]>,
                            question.gridWeights.weights,
                            maxPoints,
                        );
                    }
                    break;
            }
            break;
        }

        case "manual": {
            const rubricData = scoringData?.rubric;
            if (rubricData?.selectedLevelId && rubricData?.points !== undefined) {
                earnedPoints = rubricData.points;
                return {
                    questionId,
                    sectionId,
                    scoringType,
                    earnedPoints,
                    maxPoints,
                    percentage: maxPoints > 0 ? (earnedPoints / maxPoints) * 100 : 0,
                    isAnswered: true,
                    requiresManualReview: false,
                    rubricResponse: rubricData,
                };
            }
            if (scoringData?.manualScore?.points !== undefined) {
                earnedPoints = scoringData.manualScore.points;
            } else {
                requiresManualReview = true;
            }
            break;
        }

        case "none":
        default:
            break;
    }

    const percentage = maxPoints > 0 ? (earnedPoints / maxPoints) * 100 : 0;
    return { questionId, sectionId, scoringType, earnedPoints, maxPoints, percentage, isAnswered, requiresManualReview };
}

export function calculateSectionScore(
    section: IFormSection,
    answersByQuestionId: Map<string, IEvaluationAnswer>,
): SectionScoreResult {
    if (!section.weight?.enabled) {
        return {
            sectionId: section.id,
            sectionTitle: section.title,
            earnedPoints: 0,
            maxPoints: 0,
            percentage: 0,
            questionsScore: [],
        };
    }

    const questions = section.content.filter(isFormQuestion);
    const questionsScore: QuestionScoreResult[] = [];
    let totalEarned = 0;
    let totalMax = 0;

    for (const question of questions) {
        if (!question.weight?.enabled) continue;

        const evaluationAnswer = answersByQuestionId.get(question.id);
        const score = calculateQuestionScore(question, section.id, evaluationAnswer?.answer, evaluationAnswer?.scoringData);

        questionsScore.push(score);
        totalEarned += score.earnedPoints;
        totalMax += score.maxPoints;
    }

    const percentage = totalMax > 0 ? (totalEarned / totalMax) * 100 : 0;
    return {
        sectionId: section.id,
        sectionTitle: section.title,
        earnedPoints: totalEarned,
        maxPoints: section.weight.maxPoints,
        percentage,
        questionsScore,
    };
}

/**
 * Nota final do formulário (`finalScore`), normalizada pra `maxScore` (a escala é resolvida pelo chamador —
 * `resolveMaxScore`; default 10). Quem decide se a nota existe é o modo (`resolveGradeMode`) + `gradable`.
 */
export function calculateFormScore(
    sections: IFormSection[],
    answers: IEvaluationAnswer[],
    maxScore: number = DEFAULT_MAX_SCORE,
): FormScoreResult {
    const answersByQuestionId = new Map(answers.map((a) => [a.questionId, a]));

    const sectionsScore: SectionScoreResult[] = [];
    let totalEarned = 0;
    let totalMax = 0;
    let answeredCount = 0;
    let totalQuestionsWithWeight = 0;
    let needsReviewCount = 0;
    const pendingManualScore: string[] = [];

    for (const section of sections) {
        if (!section.weight?.enabled) continue;

        const sectionScore = calculateSectionScore(section, answersByQuestionId);
        sectionsScore.push(sectionScore);
        totalEarned += sectionScore.earnedPoints;
        totalMax += sectionScore.maxPoints;

        for (const qScore of sectionScore.questionsScore) {
            totalQuestionsWithWeight++;
            if (qScore.isAnswered) answeredCount++;
            if (qScore.requiresManualReview) needsReviewCount++;
            if (qScore.scoringType === "manual" && qScore.isAnswered && qScore.requiresManualReview) {
                pendingManualScore.push(qScore.questionId);
            }
        }
    }

    const gradable = totalMax > 0;
    const finalPercentage = gradable ? (totalEarned / totalMax) * 100 : 0;
    const finalScore = (finalPercentage / 100) * maxScore;

    return {
        totalEarnedPoints: totalEarned,
        totalMaxPoints: totalMax,
        finalScore: roundGrade(finalScore),
        finalPercentage: roundGrade(finalPercentage),
        sectionsScore,
        answeredQuestions: answeredCount,
        totalQuestions: totalQuestionsWithWeight,
        questionsNeedingReview: needsReviewCount,
        gradable,
        questionsPendingManualScore: pendingManualScore,
    };
}

/** Toda questão obrigatória (`isRequired`) do form precisa ter resposta pro submit ser aceito. */
export function findMissingRequiredQuestions(
    sections: IFormSection[],
    answers: IEvaluationAnswer[],
): { questionId: string; sectionId: string; question: string }[] {
    const answersByQuestionId = new Map(answers.map((a) => [a.questionId, a]));
    const missing: { questionId: string; sectionId: string; question: string }[] = [];

    for (const section of sections) {
        for (const content of section.content) {
            if (!isFormQuestion(content) || !content.isRequired) continue;
            const answer = answersByQuestionId.get(content.id)?.answer;
            if (!isAnsweredValue(answer)) {
                missing.push({ questionId: content.id, sectionId: section.id, question: content.question });
            }
        }
    }

    return missing;
}
