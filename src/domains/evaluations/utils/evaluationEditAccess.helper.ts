import type { EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { formatEventDateTime } from "@domains/events/helpers/eventDateFormat.helper";
import { getEvaluationEventBlock } from "./evaluationEventGuard.helper";
import { getEvaluationEditBlock } from "./evaluationStateGuard.helper";
import {
    evaluateAvailability,
    isNotStartedStatus,
    type SessionWindow,
} from "./evaluationAvailability.helper";

/**
 * "O avaliador pode editar/enviar esta avaliação AGORA?" — fonte ÚNICA da resposta (Fase 4a-6). `assertEditable`
 * (autosave/submit) lança o bloqueio como erro HTTP; o bundle do detalhe devolve o mesmo bloqueio como `edit`,
 * para o front abrir a página já somente-leitura em vez de descobrir no primeiro 409. Função PURA.
 *
 * Ordem (a causa mais útil primeiro): evento → membro do evento → estado da avaliação → bloqueio manual → janela da sessão.
 */
export interface EditAccessBlock {
    httpStatus: 403 | 409;
    code: string;
    message: string;
    details?: Record<string, unknown>;
}

export interface EditAccessInput {
    /** `null` = avaliação sem evento (apresentação, Fase C): não há guarda de evento nem de membro. */
    /** `viaInvite`: a avaliação nasceu do link de convite (conta fora do evento) — só o link a edita. */
    event: { status?: string | null; isArchived?: boolean | null; isMember: boolean; viaInvite?: boolean } | null;
    evaluation: { status: EvaluationStatus; discarded?: boolean | null; lockedAt?: Date | string | null; lockReason?: string | null };
    /** Restrição + janela da sessão do vínculo; `null` = sem sessão (nada a restringir). */
    session: { restricted: boolean; window: SessionWindow | null } | null;
    now?: Date;
}

export const availabilityBlockedMessage = (window: SessionWindow): string =>
    `Esta avaliação só abre quando a sessão começar (${formatEventDateTime(window.startsAt)}).`;

export const resolveEvaluationEditBlock = (input: EditAccessInput): EditAccessBlock | null => {
    const { event, evaluation, session } = input;

    if (event) {
        const eventBlock = getEvaluationEventBlock(event);
        if (eventBlock) {
            return { httpStatus: 409, code: eventBlock.code, message: eventBlock.message, details: { eventStatus: event.status ?? null } };
        }
        if (!event.isMember && event.viaInvite) {
            return {
                httpStatus: 403,
                code: "EVALUATION_VIA_INVITE",
                message: "Esta avaliação foi feita pelo link de convite — para continuar, abra o link que você recebeu.",
            };
        }
        if (!event.isMember) {
            return {
                httpStatus: 403,
                code: "EVALUATOR_NOT_EVENT_MEMBER",
                message: "Você não é mais membro deste evento — não é possível editar ou enviar avaliações.",
            };
        }
    }

    const stateBlock = getEvaluationEditBlock(evaluation);
    if (stateBlock) {
        return { httpStatus: 409, code: stateBlock.code, message: stateBlock.message, details: { status: evaluation.status } };
    }

    // Trava independente do status — bloqueia mesmo que o status normalmente permita edição.
    if (evaluation.lockedAt) {
        return {
            httpStatus: 409,
            code: "EVALUATION_LOCKED",
            message:
                evaluation.lockReason === "form_revision"
                    ? "A organização está ajustando o formulário — as respostas ficam pausadas até a revisão ser publicada. Suas respostas foram mantidas."
                    : evaluation.lockReason === "project_unpublished"
                      ? "Este projeto foi retirado do evento pela organização — as respostas ficam bloqueadas. Suas respostas foram mantidas."
                      : "Respostas bloqueadas — peça a um organizador/gerente para desbloquear.",
            details: { lockReason: evaluation.lockReason ?? "manual" },
        };
    }

    // A janela da sessão só impede COMEÇAR ANTES de abrir: depois que fecha a avaliação fica atrasada (`overdue`) e
    // segue respondível até o fim do evento (guarda de evento acima). Sem sessão vinculada não há janela (aberta).
    if (session?.window && isNotStartedStatus(evaluation.status)) {
        const availability = evaluateAvailability(session.restricted, session.window, input.now);
        if (availability.reason === "before_session") {
            return {
                httpStatus: 409,
                code: "EVALUATION_OUTSIDE_SESSION",
                message: availabilityBlockedMessage(session.window),
                details: {
                    reason: availability.reason,
                    sessionStartsAt: session.window.startsAt.toISOString(),
                    sessionEndsAt: session.window.endsAt.toISOString(),
                },
            };
        }
    }
    return null;
};
