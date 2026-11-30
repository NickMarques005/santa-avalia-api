import { Types } from "mongoose";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { stopEventEvaluationTimers } from "./eventEvaluationTimer.service";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { getSocketIO } from "@resources/socket";
import { scheduleEventProgress } from "@domains/events/services/eventProgress.service";
import { emitToRoom } from "@resources/socket/utils/emit";
import { EVALUATION_STARTED_STATUSES, EVALUATION_TERMINAL_STATUSES, EvaluationStatus } from "@domains/evaluations/models/evaluation.model.types";
import { evaluateAvailability } from "../utils/evaluationAvailability.helper";
import { evaluatorSocketRoom } from "../utils/evaluationSocketPayload.helper";
import { toEvaluatorView } from "../utils/evaluationVisibility.helper";
import { notifyEvaluationScheduleChanged, notifyEvaluationsAssigned, notifyEvaluatorsUnassigned } from "./evaluationNotifications.service";
import { formatScheduleMoment } from "@domains/events/helpers/evaluatorScheduleWindow.helper";
import * as projectRepo from "@domains/projects/repositories/project.repository";
import * as eventRepo from "@domains/events/repositories/eventCore.repository";
import { IsEvaluatorIneligible, fmt, loadEvaluatorEligibility } from "./evaluation.shared";

/**
 * Status inicial calculado na criação da avaliação — `available` se fora da restrição de sessão ou dentro da
 * janela da EventSession vinculada, `scheduled` caso contrário.
 */
export const computeInitialStatus = (
    restrictedToSessionPeriod: boolean,
    sessionWindow?: { startsAt: Date; endsAt: Date } | null,
): EvaluationStatus => {
    return evaluateAvailability(restrictedToSessionPeriod, sessionWindow).open ? "available" : "scheduled";
};

/** Monta os payloads de Evaluation de 1 FormAssignment — compartilhado pelo bulk-create e pelo vínculo aberto. */
export const buildEvaluationPayloadsForAssignment = (
    eventId: string,
    assignment: { _id: Types.ObjectId; formId: Types.ObjectId; projectId: Types.ObjectId; restrictedToSessionPeriod: boolean; gradedEvaluators: any[] },
    sessionWindow: { startsAt: Date; endsAt: Date } | null,
    isIneligible: IsEvaluatorIneligible = () => false,
) => {
    const status = computeInitialStatus(assignment.restrictedToSessionPeriod, sessionWindow);
    const eligible = (assignment.gradedEvaluators ?? []).filter((evaluator: any) => {
        const skip = isIneligible(assignment.projectId, evaluator.userId);
        if (skip) console.warn(`(evaluations) avaliador ${evaluator.userId} fora do projeto ${assignment.projectId}: não é membro do evento ou tem conflito de interesse — avaliação não criada.`);
        return !skip;
    });
    return eligible.map((evaluator: any) => ({
        contextType: "event" as const,
        eventId: new Types.ObjectId(eventId),
        formId: assignment.formId,
        projectId: assignment.projectId,
        formAssignmentId: assignment._id,
        evaluatorId: evaluator.userId,
        answers: [],
        status,
        scheduledAt: evaluator.scheduledAt ?? null,
    }));
};

/**
 * Materializa as Evaluations dos vínculos dados — compartilhado pelo bulk do `event-start` e pela
 * publicação de projeto em evento já `in_progress`. Idempotente: o índice único (formAssignmentId, evaluatorId)
 * descarta silenciosamente qualquer duplicata (reentrância do job, republicação).
 */
const materializeEvaluationsForAssignments = async (
    eventId: string,
    assignments: Awaited<ReturnType<typeof FormAssignmentRepository.findRawByEvent>>,
    /** Só no caminho "projeto publicado com o evento JÁ em andamento": quem ganha avaliação nova é avisado (#14). No início do evento o aviso é o #9. */
    notifyAssigned?: { eventName: string; projectId: string },
): Promise<{ createdCount: number }> => {
    if (assignments.length === 0) return { createdCount: 0 };

    const assignmentIds = assignments.map((a) => String(a._id));
    const sessionAssignments = await ProjectSessionAssignmentRepository.findByFormAssignmentIds(assignmentIds);
    const sessionAssignmentByFormAssignmentId = new Map(
        sessionAssignments.map((sa) => [String(sa.formAssignmentId), sa]),
    );

    const eventSessionIds = sessionAssignments.map((sa) => sa.eventSessionId);
    const eventSessions = eventSessionIds.length ? await EventSessionRepository.findByIds(eventSessionIds) : [];
    const eventSessionById = new Map(eventSessions.map((s: any) => [String(s._id), s]));
    const isIneligible = await loadEvaluatorEligibility(eventId, assignments);

    const payloads = assignments.flatMap((assignment) => {
        const sessionAssignment = sessionAssignmentByFormAssignmentId.get(String(assignment._id));
        const eventSession = sessionAssignment ? eventSessionById.get(String(sessionAssignment.eventSessionId)) : null;
        return buildEvaluationPayloadsForAssignment(
            eventId,
            assignment as any,
            eventSession ? { startsAt: eventSession.startsAt, endsAt: eventSession.endsAt } : null,
            isIneligible,
        );
    });

    const created = await EvaluationsRepository.createManyEvaluations(payloads);
    if (notifyAssigned) {
        // Best-effort e fora do caminho crítico: a avaliação já existe; o aviso nunca falha (nem atrasa) a publicação do projeto.
        // Sem avaliação criada (já existiam todas) a lista vai vazia e `notifyEvaluationsAssigned` não avisa ninguém.
        void notifyEvaluationsAssigned({
            event: { id: eventId, name: notifyAssigned.eventName },
            projectId: notifyAssigned.projectId,
            evaluations: created.map((doc: any) => ({ id: String(doc._id), evaluatorId: String(doc.evaluatorId) })),
        });
    }
    return { createdCount: created.length };
};

/**
 * Criação em lote (4.1) — plugada no gatilho `event-start` do worker de lifecycle. Só projeto PUBLICADO é
 * avaliável: projeto criado (ou despublicado) depois da publicação do evento fica de fora até ser publicado —
 * nesse momento `createEvaluationsForProject` gera as avaliações dele.
 */
export const bulkCreateEvaluationsForEvent = async (eventId: string): Promise<{ createdCount: number }> => {
    const assignments = await FormAssignmentRepository.findRawByEvent(eventId);
    const publishedProjectIds = await FormAssignmentRepository.findPublishedProjectIds(assignments.map((a) => a.projectId));
    return materializeEvaluationsForAssignments(
        eventId,
        assignments.filter((a) => publishedProjectIds.has(String(a.projectId))),
    );
};

/**
 * Corolário do bulk-create no sentido oposto: quando o evento encerra
 * (`event-end`, ANTES da transição pra `completed`), toda Evaluation do
 * evento ainda em status não-terminal (nunca foi avaliada, ficou parada em
 * `scheduled`/`available`/`in_progress`) é travada em
 * `not_evaluated` — é o que alimenta o campo "status" dos relatórios do
 * tipo `evaluation` e o bloco `unevaluated_projects` do tipo `event` com dado num estado terminal, nunca "solto". `updateMany`
 * é idempotente — reentrância do job (evento já sem pendências) é sempre
 * um no-op.
 */
export const finalizeEventEvaluations = async (eventId: string): Promise<{ finalizedCount: number }> => {
    // Encerramento/cancelamento: os cronômetros que estavam correndo ENCERRAM com o tempo usado.
    await stopEventEvaluationTimers(eventId);
    const result = await EvaluationsRepository.finalizeOpenEvaluationsForEvent(eventId);
    return { finalizedCount: result.modifiedCount };
};

/**
 * Corolário do bulk-create acima: se um projeto é PUBLICADO depois que o evento já virou `in_progress` (projeto
 * criado com o evento no ar, ou despublicado e republicado), o gatilho `event-start` já passou e nunca geraria as
 * Evaluations dele. Chamado por `publishProjectService` logo após publicar e por `syncEvaluationsAfterAssignmentEdit`
 * (avaliador adicionado a vínculo de projeto já publicado). Criar/excluir vínculo segue exigindo projeto
 * despublicado, então estes são os únicos gatilhos
 * necessário pós-start. Idempotente: republicar não duplica nem mexe nas avaliações já iniciadas.
 */
export const createEvaluationsForProject = async (
    eventId: string,
    projectId: string,
): Promise<{ createdCount: number }> => {
    const [event, isPublished] = await Promise.all([
        eventRepo.findEventByIdSelect(eventId, "status name"),
        projectRepo.isProjectPublished(projectId),
    ]);
    if (!event || (event as any).status !== "in_progress" || !isPublished) return { createdCount: 0 };

    const assignments = await FormAssignmentRepository.findByProject(projectId);
    return materializeEvaluationsForAssignments(eventId, assignments, { eventName: (event as any).name ?? "", projectId });
};

/**
 * Efeitos do vínculo editado com o projeto JÁ publicado (`updateFormAssignmentService`), best-effort — a edição já
 * foi gravada e nada aqui a desfaz. Remoção apaga só avaliação sem trabalho (quem já iniciou foi barrado antes).
 * Com o evento `in_progress`: avaliador novo ganha avaliação (+ aviso #14), o horário novo acompanha as avaliações
 * ainda abertas (e vai ao próprio avaliador pelo socket + aviso) e quem saiu é avisado. Antes do início não há
 * Evaluation nem avaliador a avisar: o início do evento (#9) cobre.
 */
export const syncEvaluationsAfterAssignmentEdit = async (opts: {
    event: { id: string; name: string; status?: string | null; timezone?: string | null };
    projectId: string;
    assignmentId: string;
    hasAddedEvaluators: boolean;
    removedEvaluatorIds: string[];
    rescheduled: { evaluatorId: string; scheduledAt: Date | null }[];
}): Promise<void> => {
    const { event, projectId, assignmentId } = opts;
    try {
        await EvaluationsRepository.deleteNonStartedByFormAssignmentAndEvaluators(assignmentId, opts.removedEvaluatorIds, EVALUATION_STARTED_STATUSES);
        if (event.status !== "in_progress") return;

        if (opts.hasAddedEvaluators) await createEvaluationsForProject(event.id, projectId);

        const changes: { evaluatorId: string; evaluationIds: string[]; formattedMoment: string | null }[] = [];
        for (const { evaluatorId, scheduledAt } of opts.rescheduled) {
            const updated = await EvaluationsRepository.updateScheduledAtByFormAssignmentAndEvaluator(assignmentId, evaluatorId, scheduledAt, EVALUATION_TERMINAL_STATUSES);
            if (updated.length === 0) continue;
            for (const doc of updated) {
                emitToRoom(getSocketIO(), evaluatorSocketRoom(String(doc.evaluatorId)), "evaluation:updated", toEvaluatorView(fmt(doc)));
            }
            changes.push({
                evaluatorId,
                evaluationIds: updated.map((doc) => String(doc._id)),
                formattedMoment: scheduledAt ? formatScheduleMoment(scheduledAt, event.timezone ?? undefined) : null,
            });
        }

        const eventRef = { id: event.id, name: event.name };
        void notifyEvaluationScheduleChanged({ event: eventRef, projectId, changes });
        void notifyEvaluatorsUnassigned({ event: eventRef, projectId, evaluatorIds: opts.removedEvaluatorIds });
        scheduleEventProgress(event.id);
    } catch (err) {
        console.error("(syncEvaluationsAfterAssignmentEdit) Falha ao sincronizar as avaliações do vínculo editado:", err);
    }
};
