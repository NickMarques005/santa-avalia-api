import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import * as userRepo from "@domains/users/repositories/user.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { scheduleEventProgress } from "@domains/events/services/eventProgress.service";
import { emitPresentationChanged } from "@domains/presentations/helpers/presentationSocket.helper";
import { pauseRunningPresentationTimers } from "@domains/presentations/services/presentationTimer.service";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { Evaluation } from "@app-types/features/evaluation/evaluation.types";
import { EVALUATION_TERMINAL_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { getEvaluationEventBlock } from "../utils/evaluationEventGuard.helper";
import { resolveNoShowUndoBlock, resolvePresentationNoShowUndoBlock } from "../utils/noShowUndo.helper";
import { decideNoShow } from "../utils/evaluationTransition.helper";
import * as projectRepo from "@domains/projects/repositories/project.repository";
import { loadAvailabilityContext } from "./availabilityContext.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { recordAllEvaluationsCompletedIfDone } from "./evaluationLiveActivity.service";
import { notifyLiveEvent } from "@domains/events/services/eventLiveNotifications.service";
import { canManagePresentation, isPresentationParticipant, loadPresentationEvaluationContext } from "@domains/presentations/helpers/presentationEvaluationAccess.helper";
import { EvaluationDoc, assertEvaluationEditable } from "./evaluationAnswers.service";
import { assertCanManageEvaluation, emitEvaluationUpdate, fmt, notifyEvaluationChange, throwIfBlocked, throwIfEventBlocksEvaluations } from "./evaluation.shared";

/**
 * "Não compareceu": a gestão marca qualquer avaliação; o PRÓPRIO avaliador marca a dele enquanto pode respondê-la (mesma
 * guarda do autosave — evento em andamento, membro, sem bloqueio, dentro da janela). Só a avaliação dele muda; a gestão
 * é avisada no live e decide pelo resto do grupo. Quem marcou fica gravado (`noShowById`) para o desfazer.
 */
export const markNoShowService = async (id: string, actingUid: string): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    const selfId = await resolveUserObjectId(actingUid);
    const isSelf = !!selfId && !!found.evaluatorId && String(found.evaluatorId) === String(selfId);
    if (found.contextType === "presentation") {
        await assertCanMarkPresentationNoShow(found, selfId ? String(selfId) : "", isSelf);
    } else {
        const managerEvent =
            isSelf && found.contextType === "event" && found.eventId ? await getEventWithMembers(String(found.eventId)) : null;
        const actsAsSelf = isSelf && found.contextType === "event" && !(managerEvent && checkEventPermission(managerEvent, actingUid, "canManageEvaluations"));
        if (actsAsSelf) {
            await assertEvaluationEditable(found, { external: false });
        } else {
            throwIfEventBlocksEvaluations(await assertCanManageEvaluation(found, actingUid));
        }
    }
    throwIfBlocked(decideNoShow(found), found.status);

    const updated = await EvaluationsRepository.setEvaluationNoShow(id, selfId ?? null);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    if (found.presentationId) {
        // Encerrada: o cronômetro da avaliação para (melhor esforço) e a tela ao vivo da apresentação atualiza
        await pauseRunningPresentationTimers(String(found.presentationId), { evaluationIds: [id] }).catch((err) => {
            console.error("(presentation timer) Falha ao pausar no não compareceu:", err);
        });
        emitPresentationChanged(String(found.presentationId), "evaluation");
    }
    notifyEvaluationChange({
        eventId: found.eventId ? String(found.eventId) : null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid,
        kind: "evaluation-no-show",
        subType: "evaluation_no_show",
        data: out,
    });
    return out;
};

/**
 * "Grupo não compareceu" no projeto inteiro (gestão, evento em andamento): toda avaliação ainda não terminal do
 * projeto vira `no_show` e as vagas abertas dele são encerradas (ninguém novo pega). Só vale se ninguém respondeu nada —
 * com avaliação concluída ou em andamento o grupo esteve lá, e a ausência é decidida por vínculo/avaliação.
 * Um aviso só no live (não um por avaliação).
 */
export const markProjectNoShowService = async (opts: {
    event: Parameters<typeof getEvaluationEventBlock>[0] & { id: string };
    projectId: string;
    actingUid: string;
}): Promise<{ updated: number; closedAssignments: number }> => {
    const { event, projectId, actingUid } = opts;
    const eventBlock = getEvaluationEventBlock(event);
    if (eventBlock) throw new ConflictError(eventBlock.message, eventBlock.code);

    const [project, assignments, evaluations] = await Promise.all([
        projectRepo.findEventProjectSelect(projectId, event.id, "name"),
        FormAssignmentRepository.findRawByEvent(event.id).then((all) => all.filter((a) => String(a.projectId) === projectId)),
        EvaluationsRepository.findEventEvaluationStatusesByProject(event.id, projectId),
    ]);
    if (!project) throw new NotFoundError("Projeto não encontrado neste evento.");
    if (evaluations.some((e) => e.status === "completed" || e.status === "in_progress")) {
        throw new ConflictError(
            "Este projeto já tem avaliação respondida — marque a ausência por vínculo ou por avaliação.",
            "PROJECT_HAS_ANSWERS",
        );
    }

    const targetIds = evaluations.filter((e) => !EVALUATION_TERMINAL_STATUSES.includes(e.status)).map((e) => String(e._id));
    const openToClose = assignments.filter((a) => a.accessMode === "open" && !a.openClosedAt).map((a) => String(a._id));
    if (targetIds.length === 0 && openToClose.length === 0) {
        throw new ConflictError("Não há avaliações pendentes neste projeto.", "PROJECT_NOTHING_PENDING");
    }

    const actingUser = await userRepo.findUserByUid(actingUid);
    const now = new Date();
    await Promise.all([
        targetIds.length
            ? EvaluationsRepository.markEvaluationsNoShow(targetIds, actingUser?._id ?? null, now)
            : null,
        openToClose.length ? FormAssignmentRepository.setOpenClosed(openToClose, { at: now, by: actingUser?._id ?? null }) : null,
    ]);

    try {
        const actor = actingUser ? buildActivityActor(actingUser) : undefined;
        const message = `${bold(project.name ?? "")} foi marcado como não compareceu em todas as avaliações${actor ? ` por ${actor.name}` : ""}.`;
        await recordEventActivity({
            eventId: event.id,
            kind: "evaluation-no-show",
            scope: "evaluation",
            message,
            entity: { type: "evaluation", label: project.name ?? "" },
            actor,
            resources: { projectId },
        });
        const updated = targetIds.length ? (await EvaluationsRepository.findEvaluationsByIds(targetIds)).map(fmt) : [];
        if (updated.length) emitEvaluationUpdate(event.id, "evaluation_no_show", updated[0].id, actor?.id ?? actingUid, updated);
        for (const id of openToClose) emitResourceSocket(event.id, "form_assignment", "form_assignment_updated", id, actor?.id ?? actingUid);
        await notifyLiveEvent(
            event.id,
            { subType: "evaluation_no_show", title: "Projeto não compareceu", message },
            { excludeUserId: actor?.id },
        );
        scheduleEventProgress(event.id);
        await recordAllEvaluationsCompletedIfDone(event.id);
    } catch (err) {
        console.error("(markProjectNoShow) Falha ao registrar activity/emitir socket:", err);
    }
    return { updated: targetIds.length, closedAssignments: openToClose.length };
};

/**
 * Apresentação: o próprio avaliador marca a dele enquanto pode respondê-la (guarda de `assertEvaluationEditable`); quem
 * gerencia a apresentação marca qualquer uma com ela em andamento.
 */
const assertCanMarkPresentationNoShow = async (found: EvaluationDoc, selfId: string, isSelf: boolean) => {
    const presentation = await loadPresentationEvaluationContext(found.presentationId);
    if (!presentation || presentation.isDeleted) throw new NotFoundError("Apresentação não encontrada.");
    if (selfId && canManagePresentation(presentation, selfId)) {
        if (presentation.status !== "in_progress") {
            throw new ConflictError("A apresentação não está em andamento.", "PRESENTATION_NOT_IN_PROGRESS");
        }
        return;
    }
    if (!isSelf) throw new ForbiddenError("Sem permissão para gerenciar esta avaliação.");
    await assertEvaluationEditable(found, { external: false });
};

/** Apresentação: regra em `resolvePresentationNoShowUndoBlock` (sem sessão — vale enquanto a apresentação estiver em andamento). */
const undoPresentationNoShow = async (id: string, found: EvaluationDoc, actingUid: string): Promise<Evaluation> => {
    const [selfId, presentation] = await Promise.all([
        resolveUserObjectId(actingUid),
        loadPresentationEvaluationContext(found.presentationId),
    ]);
    if (!presentation || presentation.isDeleted) throw new NotFoundError("Apresentação não encontrada.");
    const viewerId = selfId ? String(selfId) : "";
    const block = resolvePresentationNoShowUndoBlock({
        status: found.status,
        noShowById: found.noShowById,
        selfId: viewerId,
        presentationStatus: presentation.status,
        isParticipant: !!viewerId && isPresentationParticipant(presentation, viewerId),
        canManage: !!viewerId && canManagePresentation(presentation, viewerId),
    });
    if (block) throw block.httpStatus === 403 ? new ForbiddenError(block.message, block.code) : new ConflictError(block.message, block.code);

    const updated = await EvaluationsRepository.unlockEvaluation(id, "available");
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");
    const out = fmt(updated);
    notifyEvaluationChange({
        eventId: null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid,
        kind: "evaluation-no-show-undone",
        subType: "evaluation_no_show_undone",
        data: out,
    });
    emitPresentationChanged(String(found.presentationId), "evaluation");
    return out;
};

/**
 * Desfaz o "não compareceu": volta a disponível, respostas mantidas. Evento: só o próprio avaliador, pela regra de
 * `resolveNoShowUndoBlock` (a gestão usa "Voltar a disponível"). Apresentação: ver `undoPresentationNoShow`.
 */
export const undoNoShowService = async (id: string, actingUid: string): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    if (found.contextType === "presentation" && found.presentationId) return undoPresentationNoShow(id, found, actingUid);
    if (found.contextType !== "event" || !found.eventId) throw new BadRequestError("Só avaliações de evento podem ser retomadas.");
    const [selfId, event] = await Promise.all([resolveUserObjectId(actingUid), getEventWithMembers(String(found.eventId))]);
    if (!event) throw new NotFoundError("Evento não encontrado.");
    const formAssignmentId = found.formAssignmentId ? String(found.formAssignmentId) : null;
    const session = formAssignmentId ? ((await loadAvailabilityContext([formAssignmentId])).get(formAssignmentId) ?? null) : null;
    const memberIds = new Set([...(event.memberIds ?? []), ...(event.organizerIds ?? [])].map(String));

    const block = resolveNoShowUndoBlock({
        status: found.status,
        noShowById: found.noShowById,
        noShowAt: found.noShowAt,
        selfId: selfId ? String(selfId) : "",
        event,
        isMember: !!selfId && memberIds.has(String(selfId)),
        session,
        now: new Date(),
    });
    if (block) throw block.httpStatus === 403 ? new ForbiddenError(block.message, block.code) : new ConflictError(block.message, block.code);

    const updated = await EvaluationsRepository.unlockEvaluation(id, "available");
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    notifyEvaluationChange({
        eventId: String(found.eventId),
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid,
        kind: "evaluation-no-show-undone",
        subType: "evaluation_no_show_undone",
        data: out,
    });
    return out;
};
