import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { Evaluation } from "@app-types/features/evaluation/evaluation.types";
import { decideDiscard, decideLock, decideRestore, decideUnlock } from "../utils/evaluationTransition.helper";
import { notifyEvaluationReopened } from "./evaluationNotifications.service";
import { notifyExternalEvaluationReopened } from "@domains/externalEvaluators/services/externalEvaluatorMail.service";
import { assertCanManageEvaluation, fmt, notifyEvaluationChange, throwIfBlocked, throwIfEventBlocksDiscard, throwIfEventBlocksEvaluations } from "./evaluation.shared";

export const lockEvaluationService = async (id: string, actingUid: string): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    throwIfEventBlocksEvaluations(await assertCanManageEvaluation(found, actingUid));
    throwIfBlocked(decideLock(found), found.status);

    const lockedByOid = await resolveUserObjectId(actingUid);
    const updated = await EvaluationsRepository.lockEvaluation(id, lockedByOid);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    notifyEvaluationChange({
        eventId: found.eventId ? String(found.eventId) : null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid,
        kind: "evaluation-locked",
        subType: "evaluation_locked",
        data: out,
    });
    return out;
};

/**
 * Desbloqueia e, quando a avaliação estava encerrada pelo avaliador (`completed`/`no_show`), a REABRE — ver
 * `decideUnlock`. Reabrir limpa a nota (as respostas ficam) e avisa o avaliador (#17), com o motivo opcional.
 */
export const unlockEvaluationService = async (id: string, actingUid: string, input: { reason?: string } = {}): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    const event = await assertCanManageEvaluation(found, actingUid);
    throwIfEventBlocksEvaluations(event);
    if (found.lockReason === "project_unpublished") {
        throw new ConflictError("O projeto desta avaliação foi retirado do evento — republique o projeto para liberar as respostas.", "PROJECT_WITHDRAWN");
    }
    if (found.lockReason === "form_revision") {
        throw new ConflictError(
            "As respostas estão pausadas pela revisão do formulário — elas voltam ao publicar ou descartar a revisão.",
            "FORM_REVISION_PAUSED",
        );
    }

    const decision = decideUnlock(found);
    if (!decision.ok) throwIfBlocked(decision, found.status);
    const reopenTo = decision.ok ? decision.reopenTo : null;

    const unlocked = await EvaluationsRepository.unlockEvaluation(id, reopenTo ?? undefined, input.reason);
    if (!unlocked) throw new NotFoundError("Avaliação não encontrada.");
    // Bloqueio manual removido / avaliação reaberta com a revisão do form ainda pausando: a pausa continua valendo.
    const updated = (await EvaluationsRepository.relockIfFormRevisionPaused(unlocked)) ?? unlocked;

    const out = fmt(updated);
    const reopened = reopenTo !== null;
    notifyEvaluationChange({
        eventId: found.eventId ? String(found.eventId) : null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid,
        kind: reopened ? "evaluation-reopened" : "evaluation-unlocked",
        subType: reopened ? "evaluation_reopened" : "evaluation_unlocked",
        data: out,
    });
    if (reopened && !found.evaluatorId) {
        // Externo não tem notificação in-app: o aviso vai por e-mail, com o link do convite (se ainda válido).
        void notifyExternalEvaluationReopened(String(found._id), reopenTo === "in_progress" ? input.reason?.trim() || null : null);
    } else if (reopened) {
        void notifyEvaluationReopened({
            evaluation: {
                id,
                evaluatorId: String(found.evaluatorId),
                projectId: String(found.projectId),
                formId: String(found.formId),
            },
            event: { id: String(event.id), name: event.name },
            reopenedAt: new Date(),
            reason: reopenTo === "in_progress" ? input.reason?.trim() || null : null,
        });
    }
    return out;
};

/**
 * Descarta uma avaliação ENVIADA da consolidação (média/ranking/outlier). O motivo é interno ao organizador. Registra
 * quem/quando; o avaliador vê `discarded` mas não o motivo (`toEvaluatorView`). A reversão é `restoreDiscarded…`.
 */
export const discardEvaluationService = async (id: string, actingUid: string, input: { reason?: string } = {}): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    throwIfEventBlocksDiscard(await assertCanManageEvaluation(found, actingUid));
    throwIfBlocked(decideDiscard(found), found.status);

    const discardedByOid = await resolveUserObjectId(actingUid);
    const updated = await EvaluationsRepository.discardEvaluation(id, discardedByOid, input.reason);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    notifyEvaluationChange({
        eventId: found.eventId ? String(found.eventId) : null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid,
        kind: "evaluation-discarded",
        subType: "evaluation_discarded",
        data: out,
    });
    return out;
};

export const restoreDiscardedEvaluationService = async (id: string, actingUid: string): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    throwIfEventBlocksDiscard(await assertCanManageEvaluation(found, actingUid));
    throwIfBlocked(decideRestore(found), found.status);

    const updated = await EvaluationsRepository.restoreDiscardedEvaluation(id);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    notifyEvaluationChange({
        eventId: found.eventId ? String(found.eventId) : null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid,
        kind: "evaluation-discard-restored",
        subType: "evaluation_discard_restored",
        data: out,
    });
    return out;
};

/** Gestão esconde (ou volta a mostrar) o comentário geral na página pública do projeto. Não mexe na nota. */
export const setPublicFeedbackHiddenService = async (id: string, actingUid: string, hidden: boolean): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    await assertCanManageEvaluation(found, actingUid);
    if (found.status !== "completed" || !found.generalFeedback?.trim()) {
        throw new BadRequestError("Só dá para esconder o comentário de uma avaliação enviada com comentário.");
    }

    const updated = await EvaluationsRepository.setPublicFeedbackHidden(id, hidden);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");
    return fmt(updated);
};
