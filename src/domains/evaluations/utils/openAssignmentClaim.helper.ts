import { type EvaluationEventState, getEvaluationEventBlock } from "./evaluationEventGuard.helper";

/**
 * Vínculo "Aberto": qualquer membro com `canGrade` cria a própria avaliação (claim). Regras PURAS da elegibilidade — o
 * serviço só carrega os dados e aplica o resultado.
 */

/** Teto de avaliadores (designados + auto-adicionados) de um vínculo aberto quando nada foi configurado. */
export const DEFAULT_OPEN_EVALUATORS_LIMIT = 10;

export const resolveOpenEvaluatorsLimit = (limit: number | null | undefined): number =>
    typeof limit === "number" && Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : DEFAULT_OPEN_EVALUATORS_LIMIT;

export const countSlotsLeft = (limit: number | null | undefined, evaluatorCount: number): number =>
    Math.max(0, resolveOpenEvaluatorsLimit(limit) - evaluatorCount);

export const OPEN_ASSIGNMENT_CLOSED_MESSAGE = "As vagas deste vínculo foram encerradas — não dá mais para começar uma avaliação nele.";

export type ClaimBlockCode =
    | "INSUFFICIENT_EVENT_PERMISSION"
    | "EVENT_ALREADY_FINISHED"
    | "EVENT_ARCHIVED"
    | "EVENT_NOT_IN_PROGRESS"
    | "ASSIGNMENT_NOT_OPEN"
    | "PROJECT_NOT_PUBLISHED"
    | "FORM_NOT_PUBLISHED"
    | "OPEN_ASSIGNMENT_FULL"
    | "OPEN_ASSIGNMENT_CLOSED";

export interface ClaimBlock {
    code: ClaimBlockCode;
    message: string;
    /** 403 = falta permissão; 409 = estado do evento/vínculo não permite agora. */
    status: 403 | 409;
}

export interface ClaimInput {
    canGrade: boolean;
    event: EvaluationEventState;
    projectPublished: boolean;
    formPublished: boolean;
    accessMode?: string | null;
    /** Já consta em `gradedEvaluators` (designado, ou claim anterior sem Evaluation). */
    alreadyListed: boolean;
    evaluatorCount: number;
    openEvaluatorsLimit?: number | null;
    /** Vagas encerradas pela gestão: só quem já consta no vínculo ainda cria a avaliação. */
    openClosed?: boolean;
}

/** Primeiro motivo que impede o claim, ou `null` se pode criar a avaliação. */
export const resolveClaimBlock = (input: ClaimInput): ClaimBlock | null => {
    if (!input.canGrade) {
        return { code: "INSUFFICIENT_EVENT_PERMISSION", message: "Seu cargo neste evento não permite avaliar projetos.", status: 403 };
    }
    const eventBlock = getEvaluationEventBlock(input.event);
    if (eventBlock) return { code: eventBlock.code as ClaimBlockCode, message: eventBlock.message, status: 409 };

    if (!input.alreadyListed && input.accessMode !== "open") {
        return { code: "ASSIGNMENT_NOT_OPEN", message: "Este vínculo é restrito — só os avaliadores designados podem avaliá-lo.", status: 409 };
    }
    if (!input.projectPublished) {
        return { code: "PROJECT_NOT_PUBLISHED", message: "O projeto ainda não foi publicado — a avaliação não está disponível.", status: 409 };
    }
    if (!input.formPublished) {
        return { code: "FORM_NOT_PUBLISHED", message: "O formulário deste vínculo não está publicado.", status: 409 };
    }
    if (!input.alreadyListed && input.openClosed) {
        return { code: "OPEN_ASSIGNMENT_CLOSED", message: OPEN_ASSIGNMENT_CLOSED_MESSAGE, status: 409 };
    }
    if (!input.alreadyListed && countSlotsLeft(input.openEvaluatorsLimit, input.evaluatorCount) === 0) {
        return {
            code: "OPEN_ASSIGNMENT_FULL",
            message: `Este vínculo já tem o máximo de ${resolveOpenEvaluatorsLimit(input.openEvaluatorsLimit)} avaliadores.`,
            status: 409,
        };
    }
    return null;
};
