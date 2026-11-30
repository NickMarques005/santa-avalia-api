import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { calculateFormScore } from "@domains/evaluations/utils/scoring/scoreCalculator";
import { roundTo } from "../../helpers/reportStats.helper";

/** Aproveitamento médio de UMA seção/critério do formulário entre as avaliações válidas do projeto. */
export interface SectionAverage {
    sectionId: string;
    title: string;
    earnedAverage: number;
    maxPoints: number;
    percentAverage: number;
}

/**
 * Aproveitamento médio por seção/critério entre as avaliações VÁLIDAS do projeto: roda o MESMO cálculo do envio
 * (`calculateFormScore`) em cada avaliação e tira a média por seção. Só seções com peso entram (as sem peso não
 * produzem pontos) e, em cada avaliação, só as que o avaliador viu (lógica condicional). Lista vazia = o formulário não tem seção pontuada.
 */
export const averageSectionScores = (sections: IFormSection[], evaluationsAnswers: IEvaluationAnswer[][], maxScore: number): SectionAverage[] => {
    const totals = new Map<string, { title: string; order: number; earned: number; max: number; percent: number; count: number }>();

    for (const answers of evaluationsAnswers) {
        const score = calculateFormScore(sections, answers, maxScore);
        for (const section of score.sectionsScore) {
            // Seção sem pergunta pontuável visível nesta avaliação ("não exibida") não entra na média do critério.
            if (section.maxPoints <= 0) continue;
            const definition = sections.find((candidate) => candidate.id === section.sectionId);
            const entry = totals.get(section.sectionId) ?? {
                title: section.sectionTitle?.trim() || `Seção ${(definition?.order ?? totals.size) + 1}`,
                order: definition?.order ?? totals.size,
                earned: 0,
                max: section.maxPoints,
                percent: 0,
                count: 0,
            };
            entry.earned += section.earnedPoints;
            entry.percent += section.percentage;
            entry.count += 1;
            totals.set(section.sectionId, entry);
        }
    }

    return Array.from(totals.entries())
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([sectionId, entry]) => ({
            sectionId,
            title: entry.title,
            earnedAverage: roundTo(entry.earned / entry.count),
            maxPoints: entry.max,
            percentAverage: roundTo(entry.percent / entry.count, 1),
        }));
};
