import type { EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import type { SessionWindow } from "./evaluationAvailability.helper";
import { getEvaluationEventBlock, type EvaluationEventState } from "./evaluationEventGuard.helper";

export interface NoShowUndoBlock {
    httpStatus: 403 | 409;
    code: string;
    message: string;
}

/**
 * O próprio avaliador desfaz o "não compareceu" que ELE marcou (o grupo chegou atrasado, marcou por engano). Vale até o
 * fim da sessão do vínculo — ou, se marcou já depois dela (avaliação atrasada), enquanto o evento estiver em andamento.
 * O que a gestão marcou, ou depois desse prazo, só a gestão desfaz ("Voltar a disponível"). `null` = pode desfazer.
 */
export const resolveNoShowUndoBlock = (input: {
    status: EvaluationStatus;
    noShowById?: unknown;
    noShowAt?: Date | null;
    selfId: string;
    event: EvaluationEventState;
    isMember: boolean;
    session: { restricted: boolean; window: SessionWindow | null | undefined } | null;
    now: Date;
}): NoShowUndoBlock | null => {
    if (input.status !== "no_show") {
        return { httpStatus: 409, code: "EVALUATION_NOT_NO_SHOW", message: "Esta avaliação não está marcada como não compareceu." };
    }
    if (!input.noShowById || String(input.noShowById) !== input.selfId) {
        return {
            httpStatus: 403,
            code: "NO_SHOW_UNDO_FORBIDDEN",
            message: "Quem marcou o não compareceu foi a organização — peça a ela para voltar a avaliação.",
        };
    }
    if (!input.isMember) {
        return { httpStatus: 403, code: "EVALUATOR_NOT_EVENT_MEMBER", message: "Você não é mais membro deste evento." };
    }
    const eventBlock = getEvaluationEventBlock(input.event);
    if (eventBlock) return { httpStatus: 409, code: eventBlock.code, message: eventBlock.message };

    const endsAt = input.session?.restricted && input.session.window ? new Date(input.session.window.endsAt) : null;
    const markedAfterEnd = !!endsAt && !!input.noShowAt && new Date(input.noShowAt) > endsAt;
    if (endsAt && input.now > endsAt && !markedAfterEnd) {
        return {
            httpStatus: 409,
            code: "NO_SHOW_UNDO_EXPIRED",
            message: "A sessão deste projeto já terminou — peça à organização para voltar a avaliação.",
        };
    }
    return null;
};

/**
 * Apresentação (sem sessão): quem marcou desfaz enquanto a apresentação estiver em andamento e ele ainda participar; a
 * gestão da apresentação desfaz qualquer uma no mesmo prazo. `null` = pode desfazer.
 */
export const resolvePresentationNoShowUndoBlock = (input: {
    status: EvaluationStatus;
    noShowById?: unknown;
    selfId: string;
    presentationStatus: "draft" | "in_progress" | "finished";
    isParticipant: boolean;
    canManage: boolean;
}): NoShowUndoBlock | null => {
    if (input.status !== "no_show") {
        return { httpStatus: 409, code: "EVALUATION_NOT_NO_SHOW", message: "Esta avaliação não está marcada como não compareceu." };
    }
    if (input.presentationStatus !== "in_progress") {
        return { httpStatus: 409, code: "PRESENTATION_NOT_IN_PROGRESS", message: "A apresentação não está em andamento." };
    }
    if (input.canManage) return null;
    if (!input.noShowById || String(input.noShowById) !== input.selfId) {
        return {
            httpStatus: 403,
            code: "NO_SHOW_UNDO_FORBIDDEN",
            message: "Quem marcou o não compareceu foi a organização — peça a ela para voltar a avaliação.",
        };
    }
    if (!input.isParticipant) {
        return { httpStatus: 403, code: "EVALUATOR_NOT_PRESENTATION_MEMBER", message: "Você não participa mais desta apresentação." };
    }
    return null;
};
