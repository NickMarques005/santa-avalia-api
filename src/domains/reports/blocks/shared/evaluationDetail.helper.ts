import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { calculateFormScore, isFormQuestion, type QuestionScoreResult } from "@domains/evaluations/utils/scoring/scoreCalculator";
import { resolveFormFlow, toAnswersByQuestionId } from "@domains/evaluations/utils/formFlow.helper";
import type { GradeMode } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import { ReportColumn, ReportPart, ReportRow } from "../../documents/reportDocument.types";
import { formatReportCell } from "../../helpers/reportFormat.helper";
import { roundTo } from "../../helpers/reportStats.helper";
import { formatAnswer, questionTypeLabel } from "./answerFormat.helper";

/**
 * Tabela "uma linha por questão" de UMA avaliação — a mesma nos relatórios de avaliação e de projeto:
 * Seção | Questão | Obrigatória | Resposta | Nota | Máximo | Observação, com subtotal por seção e a nota final no fim.
 * Só o formulário com nota calculada (ou informada manualmente) ganha as colunas de pontos.
 */
export interface EvaluationDetailInput {
    sections: IFormSection[];
    answers: IEvaluationAnswer[];
    gradeMode: GradeMode;
    /** Escala da nota final do formulário. */
    maxScore: number;
    finalGrade: number | null;
    finalPercentage: number | null;
}

const sortedSections = (sections: IFormSection[]): IFormSection[] => [...sections].sort((a, b) => a.order - b.order);

export const sectionLabel = (section: IFormSection, index: number): string => section.title?.trim() || `Seção ${index + 1}`;

export const buildEvaluationDetailParts = (input: EvaluationDetailInput): ReportPart[] => {
    const calculated = input.gradeMode === "calculated";
    const showPoints = calculated;
    const score = calculated ? calculateFormScore(input.sections, input.answers, input.maxScore) : null;

    const questionScores = new Map<string, QuestionScoreResult>();
    for (const section of score?.sectionsScore ?? []) for (const question of section.questionsScore) questionScores.set(question.questionId, question);
    const sectionScores = new Map((score?.sectionsScore ?? []).map((section) => [section.sectionId, section]));
    const answerByQuestion = new Map(input.answers.map((answer) => [answer.questionId, answer]));
    // Lógica condicional: pergunta oculta / de seção não percorrida é "Não exibida", não "sem resposta".
    const { activeQuestionIds } = resolveFormFlow(input.sections, toAnswersByQuestionId(input.answers));

    const columns: ReportColumn[] = [
        { key: "section", label: "Seção", weight: 1.6 },
        { key: "question", label: "Questão", weight: 3 },
        { key: "type", label: "Tipo", weight: 1.3 },
        { key: "required", label: "Obrigatória", align: "center", weight: 1 },
        { key: "answer", label: "Resposta", weight: 2.6 },
        ...(showPoints
            ? [
                  { key: "points", label: "Nota", kind: "score" as const, align: "right" as const, weight: 0.8 },
                  { key: "max", label: "Máximo", kind: "score" as const, align: "right" as const, weight: 0.8 },
              ]
            : []),
        { key: "notes", label: "Observação", weight: 2 },
    ];

    const rows: ReportRow[] = [];
    const subtotalRows: number[] = [];
    const totalRows: number[] = [];

    sortedSections(input.sections).forEach((section, sectionIndex) => {
        const questions = [...section.content].filter(isFormQuestion).sort((a, b) => a.order - b.order);
        if (questions.length === 0) return;
        const label = sectionLabel(section, sectionIndex);

        for (const question of questions) {
            if (!activeQuestionIds.has(question.id)) {
                rows.push({
                    section: label,
                    question: question.question,
                    type: questionTypeLabel(question.questionType),
                    required: question.isRequired ? "Sim" : "Não",
                    answer: "Não exibida",
                    points: null,
                    max: null,
                    notes: null,
                });
                continue;
            }
            const evaluation = answerByQuestion.get(question.id);
            const scored = questionScores.get(question.id);
            const rubric = evaluation?.scoringData?.rubric;
            const noteParts = [
                rubric ? `Nível "${rubric.levelLabel}" (${rubric.points} pt)${rubric.justification ? ` — ${rubric.justification}` : ""}` : null,
                evaluation?.notes?.trim() || null,
            ].filter(Boolean);
            rows.push({
                section: label,
                question: question.question,
                type: questionTypeLabel(question.questionType),
                required: question.isRequired ? "Sim" : "Não",
                answer: formatAnswer(question, evaluation?.answer),
                points: scored && scored.scoringType !== "none" ? roundTo(scored.earnedPoints) : null,
                max: scored && scored.scoringType !== "none" ? scored.maxPoints : null,
                notes: noteParts.length > 0 ? noteParts.join(" · ") : null,
            });
        }

        const sectionScore = sectionScores.get(section.id);
        if (sectionScore && sectionScore.maxPoints > 0) {
            subtotalRows.push(rows.length);
            rows.push({
                section: label,
                question: "Subtotal da seção",
                points: roundTo(sectionScore.earnedPoints),
                max: sectionScore.maxPoints,
                notes: `${formatReportCell(roundTo(sectionScore.percentage, 1), "percent")} de aproveitamento`,
            });
        }
    });

    if (rows.length === 0) return [];

    if (showPoints && input.finalGrade !== null) {
        if (score?.gradable) {
            totalRows.push(rows.length);
            rows.push({ question: "Total de pontos", points: roundTo(score.totalEarnedPoints), max: score.totalMaxPoints });
        }
        totalRows.push(rows.length);
        rows.push({
            question: `Nota final da avaliação (escala 0–${input.maxScore})`,
            points: input.finalGrade,
            max: input.maxScore,
            notes: input.finalPercentage !== null ? formatReportCell(input.finalPercentage, "percent") : null,
        });
    }

    return [{ type: "table", columns, rows, highlightRows: subtotalRows, totalRows }];
};
