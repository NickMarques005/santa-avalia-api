/**
 * Motor de cálculo automático de pontuação — portado 1:1 de
 * `shared/lib/scoring/auto-scoring-calculations.ts` do frontend (RDN Tarefa
 * 4, seção 4.0). Não existe pacote compartilhado entre os repos, então é
 * porte de lógica pura, não import — qualquer mudança de regra precisa ser
 * replicada manualmente nos dois lados até que exista um pacote compartilhado.
 */
import { FormQuestionType, IChoiceOptionItem } from "@app-types/models/form.model.types";
import { OTHER_OPTION_ID } from "../answerValidation.helper";

/**
 * Opções pontuáveis da questão: as reais + a virtual "Outro" (id reservado) quando habilitada e com peso. A resposta
 * "Outro" deve ser convertida com `toOptionId` antes de casar com estas opções.
 */
export function withOtherOption(
    options: IChoiceOptionItem[],
    optionsConfig?: { allowOther?: boolean; otherWeight?: IChoiceOptionItem["weight"] },
): Pick<IChoiceOptionItem, "id" | "weight">[] {
    if (!optionsConfig?.allowOther || !optionsConfig.otherWeight) return options;
    return [...options, { id: OTHER_OPTION_ID, weight: optionsConfig.otherWeight }];
}

/** Linear Scale — normaliza a resposta (0-1) e multiplica pelos pontos máximos. */
export function calculateLinearScalePoints(
    response: number,
    scaleMin: number,
    scaleMax: number,
    maxPoints: number,
): number {
    const normalizedValue = (response - scaleMin) / (scaleMax - scaleMin);
    const points = normalizedValue * maxPoints;
    return Math.round(points * 100) / 100;
}

/** Rating — percentual de estrelas/corações selecionados × pontos máximos. */
export function calculateRatingPoints(response: number, scaleMax: number, maxPoints: number): number {
    const percentage = response / scaleMax;
    const points = percentage * maxPoints;
    return Math.round(points * 100) / 100;
}

/** Multiple Choice — pontos fixos da opção selecionada (0 se não configurado). */
export function calculateMultipleChoicePoints(
    selectedOptionId: string,
    options: Pick<IChoiceOptionItem, "id" | "weight">[],
): number {
    const selectedOption = options.find((opt) => opt.id === selectedOptionId);
    if (!selectedOption?.weight?.enabled) return 0;
    return selectedOption.weight.points;
}

/** Dropdown — comportamento idêntico a Multiple Choice. */
export const calculateDropdownPoints = calculateMultipleChoicePoints;

export type CheckboxesStrategy = "sum" | "capped" | "percentage";

/**
 * Checkboxes (múltipla seleção). Estratégia padrão do backend é sempre
 * "capped" (mesma decisão do frontend em `calculateQuestionResponsePoints`).
 */
export function calculateCheckboxesPoints(
    selectedOptionIds: string[],
    options: Pick<IChoiceOptionItem, "id" | "weight">[],
    maxPoints: number,
    strategy: CheckboxesStrategy = "capped",
): number {
    const selectedOptions = options.filter((opt) => selectedOptionIds.includes(opt.id) && opt.weight?.enabled);

    switch (strategy) {
        case "sum": {
            return selectedOptions.reduce((total, opt) => total + (opt.weight?.points || 0), 0);
        }
        case "capped": {
            const sum = selectedOptions.reduce((total, opt) => total + (opt.weight?.points || 0), 0);
            return Math.min(sum, maxPoints);
        }
        case "percentage": {
            const correctOptions = options.filter((opt) => opt.weight?.isCorrect);
            const correctSelected = selectedOptions.filter((opt) => opt.weight?.isCorrect);
            if (correctOptions.length === 0) return 0;
            const percentage = correctSelected.length / correctOptions.length;
            return Math.round(percentage * maxPoints * 100) / 100;
        }
        default:
            return 0;
    }
}

type GridLabels = { rows: string[]; cols: string[] };

/**
 * A resposta guarda índices ({ rowIndex: "rowIndex-colIndex" }) e o builder grava os pesos por rótulo
 * ("Linha-Coluna"): traduz a célula respondida para a chave do peso.
 */
const gridWeightKey = (grid: GridLabels, rowIndex: string, cellId: string) =>
    `${grid.rows[Number(rowIndex)]}-${grid.cols[Number(cellId.slice(cellId.lastIndexOf("-") + 1))]}`;

/** Grid (Multiple Choice Grid) — soma os pontos de cada célula selecionada. */
export function calculateGridPoints(
    responses: Record<string, string>,
    gridWeights: Record<string, number>,
    grid: GridLabels,
): number {
    let total = 0;
    Object.entries(responses).forEach(([rowIndex, cellId]) => {
        total += gridWeights[gridWeightKey(grid, rowIndex, cellId)] || 0;
    });
    return total;
}

/** Checkbox Grid — soma dos pontos de todas as células marcadas, limitado a maxPoints. */
export function calculateCheckboxGridPoints(
    responses: Record<string, string[]>,
    gridWeights: Record<string, number>,
    grid: GridLabels,
    maxPoints: number,
): number {
    let total = 0;
    Object.entries(responses).forEach(([rowIndex, cellIds]) => {
        cellIds.forEach((cellId) => {
            total += gridWeights[gridWeightKey(grid, rowIndex, cellId)] || 0;
        });
    });
    return Math.min(total, maxPoints);
}

/** Tipos de questão que suportam pontuação automática. */
export const AUTO_SCORING_QUESTION_TYPES: FormQuestionType[] = [
    "linear_scale",
    "rating",
    "multiple_choice",
    "checkboxes",
    "dropdown",
    "multiple_choice_grid",
    "checkbox_grid",
];

export function canQuestionHaveAutoScoring(questionType: FormQuestionType): boolean {
    return AUTO_SCORING_QUESTION_TYPES.includes(questionType);
}
