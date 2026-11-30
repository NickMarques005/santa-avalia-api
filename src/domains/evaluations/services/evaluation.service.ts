import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { EvaluationsRepository, type EvaluationScopeFilter, type FindEvaluationsPagedOpts } from "../repositories/evaluations.repository";
import { EvaluationModel } from "../models/evaluation.model";
import { escapeRegex } from "@domains/users/helpers/format.helpers";
import { toEvaluationTimerView } from "../utils/evaluationTimer.helper";
import { stopEventEvaluationTimers } from "./eventEvaluationTimer.service";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { UserModel } from "@domains/users/models/user.model";
import * as userRepo from "@domains/users/repositories/user.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { getSocketIO } from "@resources/socket";
import { scheduleEventProgress } from "@domains/events/services/eventProgress.service";
import { checkMainTaskProgressIfPending } from "@domains/events/services/eventMainTasks.service";
import { emitToRoom } from "@resources/socket/utils/emit";
import { emitPresentationChanged } from "@domains/presentations/helpers/presentationSocket.helper";
import { pauseRunningPresentationTimers } from "@domains/presentations/services/presentationTimer.service";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import {
    Evaluation,
    EvaluationListItem,
    EvaluationsOverviewSummary,
} from "@app-types/features/evaluation/evaluation.types";
import {
    EVALUATION_STARTED_STATUSES,
    EVALUATION_TERMINAL_STATUSES,
    EvaluationContextType,
    EvaluationStatus,
    IEvaluationAnswer,
} from "@app-types/models/evaluation.model.types";
import { EventEvaluationSettings } from "@app-types/features/event/event.settings.types";
import { findInvalidAnswers, findMissingRequiredQuestions } from "../utils/scoring/scoreCalculator";
import { resolveSubmissionGrade } from "../utils/scoring/submissionGrade.helper";
import { resolveFormFlow, toAnswersByQuestionId } from "../utils/formFlow.helper";
import { markResultStale } from "./consolidation.service";
import { countAnsweredQuestions, countFormQuestions, resolveEventEndIso } from "../utils/evaluationListItem.helper";
import {
    SessionWindow,
    deriveEvaluationStatus,
    evaluateAvailability,
    isLateStart,
    isNotStartedStatus,
} from "../utils/evaluationAvailability.helper";
import { evaluatorSocketRoom, toEvaluationProgressSummary } from "../utils/evaluationSocketPayload.helper";
import { EvaluationEventState, getEvaluationDiscardEventBlock, getEvaluationEventBlock } from "../utils/evaluationEventGuard.helper";
import { resolveNoShowUndoBlock, resolvePresentationNoShowUndoBlock } from "../utils/noShowUndo.helper";
import { EditAccessInput, resolveEvaluationEditBlock } from "../utils/evaluationEditAccess.helper";
import { toEvaluatorView } from "../utils/evaluationVisibility.helper";
import { conflictKey } from "../utils/evaluatorConflict.helper";
import { assertEvaluatorNotInProjectGroup, loadConflictedPairs } from "./evaluatorConflict.service";
import { TransitionBlock, decideDiscard, decideLock, decideNoShow, decideRestore, decideUnlock } from "../utils/evaluationTransition.helper";
import {
    notifyEvaluationReopened,
    notifyEvaluationScheduleChanged,
    notifyEvaluationsAssigned,
    notifyEvaluatorsUnassigned,
} from "./evaluationNotifications.service";
import { formatScheduleMoment } from "@domains/events/helpers/evaluatorScheduleWindow.helper";
import { attachmentStorageService } from "@resources/storage/services/attachmentStorage.service";
import {
    evaluationAttachmentKey,
    findInvalidAttachmentRefs,
    findUnreferencedAttachments,
} from "../utils/attachments/evaluationAttachment.helper";

/** Avaliação para o cliente: o cronômetro sai já calculado (rodando? quanto passou?) — a tela não depende do próprio relógio. */
export const fmt = (doc: unknown): Evaluation => {
    const out = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as Evaluation;
    if (out.timer !== undefined) out.timer = toEvaluationTimerView(out.timer as never);
    return out;
};

import { loadAvailabilityContext, type AvailabilityContext } from "./availabilityContext.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { recordAllEvaluationsCompletedIfDone } from "./evaluationLiveActivity.service";
import { externalEvaluatorNameOf, isExternalEvaluation, isInvitedAccountEvaluation } from "../utils/evaluatorIdentity.helper";
import { notifyExternalEvaluationReopened } from "@domains/externalEvaluators/services/externalEvaluatorMail.service";
import { notifyLiveEvent } from "@domains/events/services/eventLiveNotifications.service";
import {
    canManagePresentation,
    canRevisePresentationEvaluation,
    getPresentationEvaluationBlock,
    getPresentationTurnBlock,
    isPresentationParticipant,
    loadPresentationEvaluationContext,
} from "@domains/presentations/helpers/presentationEvaluationAccess.helper";
export { loadAvailabilityContext, type AvailabilityContext };

/**
 * Status efetivo de cada avaliação NESTE instante: `scheduled`/`available` são recalculados a partir da janela
 * da sessão (o valor persistido só vale no momento da criação e nenhum job o atualiza — D2); os demais status
 * são fatos já gravados e passam intactos. Não persiste nada.
 */
const deriveStatuses = async (
    rows: { status: EvaluationStatus; formAssignmentId?: Types.ObjectId }[],
): Promise<EvaluationStatus[]> => {
    const notStarted = rows.filter((row) => isNotStartedStatus(row.status) && row.formAssignmentId);
    const context = await loadAvailabilityContext(notStarted.map((row) => String(row.formAssignmentId)));
    const now = new Date();
    return rows.map((row) => {
        const entry = row.formAssignmentId ? context.get(String(row.formAssignmentId)) : undefined;
        if (!entry || !isNotStartedStatus(row.status)) return row.status;
        return deriveEvaluationStatus(row.status, evaluateAvailability(entry.restricted, entry.window, now));
    });
};

/**
 * Formata a página de evaluations e resolve, em lote (5 queries por página,
 * não por item), os nomes e extras que a UI das listagens precisa — só as listagens
 * usam; `GET /evaluations/:id` e o resto continuam devolvendo `fmt` puro.
 * A lista NÃO leva as respostas (peso e privacidade): vai `answeredCount`/`questionsTotal` para a barra de progresso.
 */
const fmtWithDisplayNames = async (docs: unknown[]): Promise<EvaluationListItem[]> => {
    const rows = docs as {
        projectId: Types.ObjectId;
        evaluatorId: Types.ObjectId | null;
        external?: { name?: string } | null;
        invite?: { inviteId?: Types.ObjectId } | null;
        formId: Types.ObjectId;
        eventId?: Types.ObjectId | null;
        status: EvaluationStatus;
        formAssignmentId?: Types.ObjectId;
        answers?: IEvaluationAnswer[];
    }[];
    const uniqueIds = (pick: (row: (typeof rows)[number]) => Types.ObjectId | null | undefined) =>
        Array.from(new Set(rows.map((row) => pick(row)).filter(Boolean).map(String)));

    const [projects, evaluators, forms, events, derivedStatuses] = await Promise.all([
        ProjectModel.find({ _id: { $in: uniqueIds((r) => r.projectId) } }).select("name image.url").lean().exec(),
        UserModel.find({ _id: { $in: uniqueIds((r) => r.evaluatorId) } }).select("name avatar").lean().exec(),
        FormModel.find({ _id: { $in: uniqueIds((r) => r.formId) } }).select("title sections theme.color settings.evaluation.scoringMode formSnapshot.url").lean().exec(),
        AcademicEventModel.find({ _id: { $in: uniqueIds((r) => r.eventId) } }).select("name effectiveEndAt extendedEndAt").lean().exec(),
        deriveStatuses(rows),
    ]);
    const projectById = new Map(projects.map((p) => [String(p._id), p]));
    const evaluatorById = new Map(evaluators.map((u) => [String(u._id), u]));
    const formById = new Map(forms.map((f) => [String(f._id), f]));
    const eventById = new Map(events.map((e) => [String(e._id), e]));

    return docs.map((doc, index) => {
        const row = rows[index];
        const project = projectById.get(String(row.projectId));
        const evaluator = row.evaluatorId ? (evaluatorById.get(String(row.evaluatorId)) as { name?: string; avatar?: string } | undefined) : undefined;
        const form = formById.get(String(row.formId)) as
            | { title?: string; sections?: { content?: { type?: string }[] }[]; theme?: { color?: string }; settings?: { evaluation?: { scoringMode?: string } }; formSnapshot?: { url?: string } | null }
            | undefined;
        const event = row.eventId ? eventById.get(String(row.eventId)) : undefined;
        const { answers: _answers, ...rest } = fmt(doc) as unknown as Record<string, unknown>;
        return {
            ...rest,
            status: derivedStatuses[index],
            projectName: project?.name ?? null,
            projectImageUrl: (project as { image?: { url?: string } | null } | undefined)?.image?.url ?? null,
            evaluatorName: evaluator?.name ?? externalEvaluatorNameOf(row),
            evaluatorAvatarUrl: evaluator?.avatar || null,
            isExternalEvaluator: isExternalEvaluation(row),
            isInvitedEvaluator: isInvitedAccountEvaluation(row),
            formTitle: form?.title ?? null,
            formThemeColor: form?.theme?.color ?? null,
            formSnapshotUrl: form?.formSnapshot?.url ?? null,
            hasScoring: form?.settings?.evaluation?.scoringMode === "enabled",
            eventName: (event as { name?: string } | undefined)?.name ?? null,
            eventEndAt: resolveEventEndIso(event as Parameters<typeof resolveEventEndIso>[0]),
            answeredCount: countAnsweredQuestions(row.answers, form?.sections),
            questionsTotal: countFormQuestions(form?.sections, row.answers),
        } as unknown as EvaluationListItem;
    });
};

/**
 * Mescla respostas incrementais (autosave manda só o que mudou) sobre o
 * array já persistido — upsert por `questionId`, preserva ordem das
 * respostas já existentes e acrescenta as novas no final.
 */
const mergeAnswers = (existing: IEvaluationAnswer[], incoming: IEvaluationAnswer[]): IEvaluationAnswer[] => {
    const byQuestionId = new Map(existing.map((a) => [a.questionId, a]));
    for (const answer of incoming) {
        byQuestionId.set(answer.questionId, answer);
    }
    return Array.from(byQuestionId.values());
};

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

const EVALUATION_ACTIVITY_MESSAGE: Record<
    | "evaluation-completed"
    | "evaluation-claimed"
    | "evaluation-released"
    | "evaluation-locked"
    | "evaluation-unlocked"
    | "evaluation-reopened"
    | "evaluation-discarded"
    | "evaluation-discard-restored"
    | "evaluation-no-show"
    | "evaluation-no-show-undone"
    | "evaluation-started",
    (projectName: string, formTitle: string, extra?: string, actorName?: string) => string
> = {
    "evaluation-completed": (projectName, formTitle) => `Avaliação de ${bold(formTitle)} para ${bold(projectName)} foi concluída.`,
    "evaluation-locked": (projectName, formTitle) => `Avaliação de ${bold(formTitle)} para ${bold(projectName)} foi bloqueada.`,
    "evaluation-unlocked": (projectName, formTitle) => `Avaliação de ${bold(formTitle)} para ${bold(projectName)} foi desbloqueada.`,
    "evaluation-reopened": (projectName, formTitle) => `Avaliação de ${bold(formTitle)} para ${bold(projectName)} foi reaberta para edição.`,
    "evaluation-discarded": (projectName, formTitle) => `Avaliação de ${bold(formTitle)} para ${bold(projectName)} foi descartada da consolidação.`,
    "evaluation-discard-restored": (projectName, formTitle) => `Avaliação de ${bold(formTitle)} para ${bold(projectName)} voltou à consolidação.`,
    "evaluation-no-show": (projectName, formTitle, _extra, actorName) =>
        `${bold(projectName)} foi marcado como não compareceu em ${bold(formTitle)}${actorName ? ` por ${bold(actorName)}` : ""}.`,
    "evaluation-no-show-undone": (projectName, formTitle, _extra, actorName) =>
        `${actorName ? bold(actorName) : "O avaliador"} desfez o não compareceu de ${bold(projectName)} em ${bold(formTitle)} — a avaliação voltou a ficar disponível.`,
    "evaluation-started": (projectName, formTitle, _extra, actorName) =>
        `${actorName ? bold(actorName) : "Um avaliador"} começou a avaliar ${bold(formTitle)} do projeto ${bold(projectName)}.`,
    "evaluation-claimed": (projectName, formTitle) => `Um avaliador iniciou sua avaliação de ${bold(formTitle)} para ${bold(projectName)}.`,
    "evaluation-released": (projectName, formTitle, _extra, actorName) =>
        `${actorName ? bold(actorName) : "Um avaliador"} desistiu da vaga em ${bold(formTitle)} do projeto ${bold(projectName)}.`,
};

/**
 * Socket de uma mudança de avaliação. A room `event:{id}` recebe só o RESUMO de andamento (sem respostas, nota ou
 * comentário — ver `evaluationSocketPayload.helper`); o payload completo vai apenas ao próprio avaliador
 * (`evaluation:updated`), para sincronizar abas/dispositivos e reagir a bloqueio/desbloqueio.
 */
export const emitEvaluationUpdate = (
    eventId: string,
    subType: EventResourceSubType,
    resourceId: string,
    updatedById: string,
    data?: Evaluation | Evaluation[],
) => {
    const evaluations = data === undefined ? [] : Array.isArray(data) ? data : [data];
    const summary = data === undefined ? undefined : Array.isArray(data) ? data.map(toEvaluationProgressSummary) : toEvaluationProgressSummary(data);

    emitResourceSocket(eventId, "evaluation", subType, resourceId, updatedById, summary);
    for (const evaluation of evaluations) {
        // Externo não tem room pessoal (sem conta): a página pública relê pela API.
        if (evaluation.evaluatorId) emitToRoom(getSocketIO(), evaluatorSocketRoom(evaluation.evaluatorId), "evaluation:updated", toEvaluatorView(evaluation));
    }
    // Painel agregado (coalescido em 2 s): qualquer mudança de avaliação — inclusive o autosave — pode mexer nos contadores.
    scheduleEventProgress(eventId);
};

/** Mudanças que alteram o que entra na média do projeto (envio, reabertura, descarte, restauração) — marcam o resultado como defasado. */
const RESULT_AFFECTING_KINDS = new Set<keyof typeof EVALUATION_ACTIVITY_MESSAGE>([
    "evaluation-completed",
    "evaluation-reopened",
    "evaluation-discarded",
    "evaluation-discard-restored",
]);

export const notifyEvaluationChange = async (opts: {
    /** null = contextType "presentation" (Fase C) — sem EventActivity/room de socket definida ainda pra esse caso. */
    eventId: string | null;
    evaluationId: string;
    projectId: string;
    formId: string;
    actingUid?: string | null;
    /** Avaliador externo (sem conta): só o nome do convite, para as mensagens. */
    externalName?: string;
    kind: keyof typeof EVALUATION_ACTIVITY_MESSAGE;
    subType: EventResourceSubType;
    data?: Evaluation | Evaluation[];
    extraMessage?: string;
    /** Só registra a activity: o chamador já emitiu o próprio socket (ex.: autosave). */
    silent?: boolean;
}) => {
    if (!opts.eventId) return;
    if (RESULT_AFFECTING_KINDS.has(opts.kind)) await markResultStale(opts.eventId, opts.projectId); // best-effort: nunca lança
    try {
        const [project, form, actingUser] = await Promise.all([
            ProjectModel.findById(opts.projectId).select("name").lean(),
            FormModel.findById(opts.formId).select("title").lean(),
            opts.actingUid ? userRepo.findUserByUid(opts.actingUid) : null,
        ]);
        const actor = actingUser ? buildActivityActor(actingUser) : undefined;
        const actorName = actor?.name ?? (opts.externalName ? `${opts.externalName} (externo)` : undefined);

        await recordEventActivity({
            eventId: opts.eventId,
            kind: opts.kind as EventActivityKind,
            scope: "evaluation",
            message: EVALUATION_ACTIVITY_MESSAGE[opts.kind](project?.name ?? "", form?.title ?? "", opts.extraMessage, actorName),
            entity: { type: "evaluation", label: form?.title ?? "" },
            // Externo não tem conta: o nome vira o ator só no feed (sem perfil), senão o card cai no avatar do sistema.
            actor: actor ?? (actorName ? { id: `external:${opts.evaluationId}`, name: actorName, avatarUrl: null } : undefined),
            resources: { projectId: opts.projectId, formId: opts.formId, evaluationId: opts.evaluationId },
        });

        if (!opts.silent) emitEvaluationUpdate(opts.eventId, opts.subType, opts.evaluationId, actor?.id ?? opts.actingUid ?? "system", opts.data);
        // Painel "Notificações do Evento" do live: só o que pede atenção de quem gerencia (quem agiu não recebe o próprio aviso).
        if (opts.kind === "evaluation-started") {
            await notifyLiveEvent(
                opts.eventId,
                {
                    subType: "evaluation_started",
                    title: "Avaliação iniciada",
                    message: `${actorName ?? "Um avaliador"} começou a avaliar ${bold(form?.title ?? "")} do projeto ${bold(project?.name ?? "")}.`,
                    dedupeKey: `live-evaluation-started:${opts.evaluationId}`,
                },
                { excludeUserId: actor?.id },
            );
        } else if (opts.kind === "evaluation-no-show") {
            await notifyLiveEvent(
                opts.eventId,
                {
                    subType: "evaluation_no_show",
                    title: "Projeto não compareceu",
                    message: `${bold(project?.name ?? "")} foi marcado como não compareceu em ${bold(form?.title ?? "")}${actor ? ` por ${actor.name}` : ""}.`,
                },
                { excludeUserId: actor?.id },
            );
        } else if (opts.kind === "evaluation-no-show-undone") {
            await notifyLiveEvent(
                opts.eventId,
                {
                    subType: "evaluation_no_show_undone",
                    title: "Projeto voltou a ser avaliado",
                    message: `${actor?.name ?? "Um avaliador"} desfez o não compareceu de ${bold(project?.name ?? "")} em ${bold(form?.title ?? "")}.`,
                },
                { excludeUserId: actor?.id },
            );
        }
        if (opts.kind === "evaluation-completed" || opts.kind === "evaluation-no-show") {
            await recordAllEvaluationsCompletedIfDone(opts.eventId);
        }
    } catch (err) {
        console.error("(notifyEvaluationChange) Falha ao registrar activity/emitir socket:", err);
    }
};

/** `true` = esse avaliador NÃO deve ganhar avaliação neste projeto (não é mais membro do evento ou tem conflito de interesse). */
type IsEvaluatorIneligible = (projectId: unknown, evaluatorId: unknown) => boolean;

/**
 * Quem não pode receber avaliação, em lote (2 consultas): (a) não é mais membro do evento — a limpeza ao remover
 * membro é best-effort e a materialização não pode recriar o que ela apagou; (b) é integrante do grupo do projeto
 * (conflito de interesse). Barrar aqui vale mesmo para vínculos anteriores à regra de criação.
 */
const loadEvaluatorEligibility = async (
    eventId: string,
    assignments: { projectId: unknown; gradedEvaluators?: { userId: unknown }[] }[],
): Promise<IsEvaluatorIneligible> => {
    const [event, conflicts] = await Promise.all([
        AcademicEventModel.findById(eventId).select("memberIds organizerIds").lean().exec(),
        loadConflictedPairs(assignments),
    ]);
    const memberIds = event ? new Set([...(event.memberIds ?? []), ...(event.organizerIds ?? [])].map(String)) : null;
    return (projectId, evaluatorId) =>
        (memberIds !== null && !memberIds.has(String(evaluatorId))) || conflicts.has(conflictKey(String(projectId), String(evaluatorId)));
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
 * tipo `evaluation` e o bloco `unevaluated_projects` do tipo `event` (RDN
 * Relatórios §16) com dado num estado terminal, nunca "solto". `updateMany`
 * é idempotente — reentrância do job (evento já sem pendências) é sempre
 * um no-op.
 */
export const finalizeEventEvaluations = async (eventId: string): Promise<{ finalizedCount: number }> => {
    // Encerramento/cancelamento: os cronômetros que estavam correndo ENCERRAM com o tempo usado.
    await stopEventEvaluationTimers(eventId);
    const result = await EvaluationModel.updateMany(
        { eventId, status: { $nin: EVALUATION_TERMINAL_STATUSES } },
        { $set: { status: "not_evaluated" } },
    ).exec();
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
        AcademicEventModel.findById(eventId).select("status name").lean(),
        ProjectModel.exists({ _id: projectId, isPublished: true, isDeleted: false }),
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

/**
 * Checa se `actingUid` pode gerenciar (lock/unlock/no-show/ver de terceiro)
 * uma Evaluation que não é dele — carrega o evento (ou, na Fase C,
 * apresentação) a partir da própria Evaluation, sem depender de `:eventId`
 * na rota (rotas de ação individual são flat, `/evaluations/...`).
 * Organizador do evento passa em qualquer permissão (checkEventPermission).
 */
const assertCanManageEvaluation = async (
    evaluation: { contextType: EvaluationContextType; eventId?: Types.ObjectId | null },
    actingUid: string,
) => {
    if (evaluation.contextType !== "event" || !evaluation.eventId) {
        // Fase C (Apresentação) ainda não gera Evaluation com esse contextType.
        throw new BadRequestError("Gestão de avaliação de apresentação ainda não implementada.");
    }
    const event = await getEventWithMembers(String(evaluation.eventId));
    if (!event) throw new NotFoundError("Evento não encontrado.");
    if (!checkEventPermission(event, actingUid, "canManageEvaluations")) {
        throw new ForbiddenError("Sem permissão para gerenciar esta avaliação.");
    }
    return event;
};

/** Dono da avaliação ou quem gerencia avaliações do evento; `isSelf` diz qual dos dois. */
export const assertCanViewEvaluation = async (
    found: { evaluatorId: Types.ObjectId | null; contextType: EvaluationContextType; eventId?: Types.ObjectId | null },
    requesterUid: string,
): Promise<{ isSelf: boolean }> => {
    const selfId = await resolveUserObjectId(requesterUid);
    const isSelf = !!selfId && !!found.evaluatorId && String(found.evaluatorId) === String(selfId);
    if (!isSelf) await assertCanManageEvaluation(found, requesterUid);
    return { isSelf };
};

/** Cada arquivo citado numa resposta `file_upload` precisa ser um anexo desta avaliação, da mesma questão. */
const assertAttachmentRefs = (found: { attachments?: unknown }, answers: IEvaluationAnswer[]) => {
    const invalid = findInvalidAttachmentRefs(answers, (found.attachments ?? []) as { id: string; questionId: string }[]);
    if (invalid.length > 0) throw new BadRequestError("Há arquivo anexado que não pertence a esta avaliação.");
};

/** No envio, apaga os anexos que nenhuma resposta cita (enviados e depois trocados/removidos). Best-effort: não derruba o envio. */
const pruneUnreferencedAttachments = async (
    id: string,
    found: { attachments?: unknown },
    answers: IEvaluationAnswer[],
) => {
    const orphans = findUnreferencedAttachments(answers, (found.attachments ?? []) as { id: string; mimeType: string }[]);
    if (orphans.length === 0) return;
    try {
        await EvaluationModel.updateOne({ _id: id }, { $pull: { attachments: { id: { $in: orphans.map((item) => item.id) } } } });
        await Promise.all(orphans.map((item) => attachmentStorageService.delete(evaluationAttachmentKey(id, item))));
    } catch (err) {
        console.error("(submitEvaluation) Falha ao limpar anexos órfãos:", err);
    }
};

const DERIVED_FILTER_STATUSES: EvaluationStatus[] = ["scheduled", "available", "overdue"];

/**
 * Traduz o filtro de status pedido. `scheduled`/`available`/`overdue` são DERIVADOS (relógio × janela da sessão; o
 * valor gravado só vale na criação), então filtrar pelo gravado devolveria a lista errada: aqui as não iniciadas do
 * escopo são derivadas e só os ids que casam entram na consulta. Só status gravados ⇒ filtro direto, como antes.
 */
const resolveStatusFilter = async (
    scope: EvaluationScopeFilter,
    requested?: EvaluationStatus[],
): Promise<Pick<FindEvaluationsPagedOpts, "statuses" | "derivedMatch">> => {
    if (!requested?.length) return {};
    if (!requested.some((status) => DERIVED_FILTER_STATUSES.includes(status))) return { statuses: requested };

    const wanted = new Set(requested.filter((status) => DERIVED_FILTER_STATUSES.includes(status)));
    const candidates = await EvaluationsRepository.findNotStartedForFilter(scope);
    const derived = await deriveStatuses(candidates as { status: EvaluationStatus; formAssignmentId?: Types.ObjectId }[]);
    const ids = candidates.filter((_, index) => wanted.has(derived[index])).map((row) => String(row._id));
    return { derivedMatch: { statuses: requested.filter((status) => !DERIVED_FILTER_STATUSES.includes(status)), ids } };
};

const SEARCH_ID_CAP = 500;

/**
 * `?search=` das listagens (ex.: dropdown de origem dos relatórios): a avaliação não guarda nomes, então o termo vira
 * ids de projetos (do evento, quando houver) e, na visão de gestão, de avaliadores com nome parecido + nome do externo.
 */
const resolveEvaluationSearch = async (
    term: string | undefined,
    opts: { eventId?: string; byEvaluator: boolean },
): Promise<Pick<FindEvaluationsPagedOpts, "search">> => {
    const trimmed = term?.trim().slice(0, 100);
    if (!trimmed) return {};
    const regex = new RegExp(escapeRegex(trimmed), "i");
    const [projects, users] = await Promise.all([
        ProjectModel.find({ name: regex, ...(opts.eventId && { eventId: new Types.ObjectId(opts.eventId) }) })
            .select("_id")
            .limit(SEARCH_ID_CAP)
            .lean()
            .exec(),
        opts.byEvaluator ? UserModel.find({ name: regex }).select("_id").limit(SEARCH_ID_CAP).lean().exec() : Promise.resolve([]),
    ]);
    return {
        search: {
            projectIds: projects.map((project) => project._id as Types.ObjectId),
            evaluatorIds: users.map((user) => user._id as Types.ObjectId),
            externalName: opts.byEvaluator ? regex : null,
        },
    };
};

export interface ListMyEvaluationsOpts {
    requesterUid: string;
    /** Nome do projeto. */
    search?: string;
    eventId?: string;
    presentationId?: string;
    projectId?: string;
    formAssignmentId?: string;
    contextType?: EvaluationContextType;
    status?: EvaluationStatus;
    /** Vários status de uma vez (vence `status`). */
    statuses?: EvaluationStatus[];
    page: number;
    limit: number;
}

/** `GET /evaluations/mine` — cross-evento e (Fase C) cross-apresentação, sempre escopado ao próprio avaliador. */
export const listMyEvaluationsService = async (opts: ListMyEvaluationsOpts) => {
    const selfId = await resolveUserObjectId(opts.requesterUid);
    if (!selfId) throw new NotFoundError("Usuário não encontrado.");

    const scope: EvaluationScopeFilter = {
        evaluatorId: String(selfId),
        eventId: opts.eventId,
        presentationId: opts.presentationId,
        projectId: opts.projectId,
        formAssignmentId: opts.formAssignmentId,
        contextType: opts.contextType,
    };
    const statusFilter = await resolveStatusFilter(scope, opts.statuses ?? (opts.status ? [opts.status] : undefined));
    const result = await EvaluationsRepository.findEvaluationsPaged({
        ...scope,
        ...statusFilter,
        ...(await resolveEvaluationSearch(opts.search, { eventId: opts.eventId, byEvaluator: false })),
        page: opts.page,
        limit: opts.limit,
    });
    return { ...result, items: (await fmtWithDisplayNames(result.items)).map(toEvaluatorView) };
};

export interface ListEventEvaluationsForManagementOpts {
    eventId: string;
    evaluatorId?: string;
    projectId?: string;
    formAssignmentId?: string;
    status?: EvaluationStatus;
    /** Nome do projeto ou do avaliador. */
    search?: string;
    page: number;
    limit: number;
}

/**
 * `GET /events/:eventId/evaluations` — visão de gestão de TODAS as
 * evaluations de 1 evento. Gate de permissão (`canManageEvaluations` ou
 * organizador) já é feito na rota (`requireEventPermission`), não aqui.
 */
export const listEventEvaluationsForManagementService = async (opts: ListEventEvaluationsForManagementOpts) => {
    const scope: EvaluationScopeFilter = {
        eventId: opts.eventId,
        evaluatorId: opts.evaluatorId,
        projectId: opts.projectId,
        formAssignmentId: opts.formAssignmentId,
    };
    const statusFilter = await resolveStatusFilter(scope, opts.status ? [opts.status] : undefined);
    const result = await EvaluationsRepository.findEvaluationsPaged({
        ...scope,
        ...statusFilter,
        ...(await resolveEvaluationSearch(opts.search, { eventId: opts.eventId, byEvaluator: true })),
        page: opts.page,
        limit: opts.limit,
    });
    return { ...result, items: await fmtWithDisplayNames(result.items) };
};

/** `GET /evaluations/overview-summary` — resumo cross-evento/contexto (mesmo espírito de `TasksOverviewSummary`). */
export const getEvaluationsOverviewSummaryService = async (requesterUid: string): Promise<EvaluationsOverviewSummary> => {
    const emptySummary: EvaluationsOverviewSummary = {
        totalCount: 0,
        pendingCount: 0,
        completedCount: 0,
        noShowCount: 0,
        overdueCount: 0,
    };

    const selfId = await resolveUserObjectId(requesterUid);
    if (!selfId) return emptySummary;

    const { statusRows, overdueCount } = await EvaluationsRepository.getEvaluationsOverviewCounts(String(selfId));
    const countByStatus = new Map(statusRows.map((r) => [r._id, r.count]));
    const pendingCount =
        (countByStatus.get("scheduled") ?? 0) +
        (countByStatus.get("available") ?? 0) +
        (countByStatus.get("in_progress") ?? 0);
    const totalCount = Array.from(countByStatus.values()).reduce((sum, count) => sum + count, 0);

    return {
        totalCount,
        pendingCount,
        completedCount: countByStatus.get("completed") ?? 0,
        noShowCount: countByStatus.get("no_show") ?? 0,
        overdueCount,
    };
};

export const getEvaluationByIdService = async (id: string, requesterUid: string): Promise<Evaluation> => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");

    const { isSelf } = await assertCanViewEvaluation(found, requesterUid);
    const [status] = await deriveStatuses([found]);
    const evaluation = { ...fmt(found), status };
    return isSelf ? toEvaluatorView(evaluation) : evaluation;
};

/** Só um evento em andamento aceita autosave/envio e ações de gestão (lock/unlock/no-show) — ver `getEvaluationEventBlock`. */
const throwIfEventBlocksEvaluations = (event: EvaluationEventState) => {
    const block = getEvaluationEventBlock(event);
    if (block) throw new ConflictError(block.message, block.code, { eventStatus: event.status ?? null });
};

/** Aplica o veredito das transições puras (`evaluationTransition.helper`): bloqueio ⇒ 409 com código e o status atual. */
const throwIfBlocked = (decision: { ok: true } | TransitionBlock | { ok: true; reopenTo: EvaluationStatus | null }, status: EvaluationStatus) => {
    if (!decision.ok) throw new ConflictError(decision.message, decision.code, { status });
};

/** Descartar/restaurar também vale com o evento já encerrado (correção do organizador sobre o resultado) — ver `getEvaluationDiscardEventBlock`. */
const throwIfEventBlocksDiscard = (event: EvaluationEventState & { lifecycle?: { resultsPublishedAt?: Date | string | null } | null }) => {
    const block = getEvaluationDiscardEventBlock({ ...event, resultsPublishedAt: event.lifecycle?.resultsPublishedAt ?? event.resultsPublishedAt });
    if (block) throw new ConflictError(block.message, block.code, { eventStatus: event.status ?? null });
};

/**
 * Garante que quem está editando (autosave/submit) é o próprio avaliador designado e que a avaliação pode ser editada
 * agora. A decisão (evento → membro → estado → bloqueio manual → janela da sessão) é a função pura
 * `resolveEvaluationEditBlock` — a mesma que o bundle do detalhe devolve como `edit`, então tela e 409 nunca divergem.
 * `startedLate` = esta edição é o PRIMEIRO toque e acontece depois do fim da sessão (resposta atrasada).
 */
/**
 * `revision`: o chamador grava SÓ por um novo envio (submit) ou acrescenta anexo — na apresentação com "revisar após
 * enviar", a avaliação enviada passa nesses dois casos. Autosave e apagar anexo nunca usam (desistir da revisão não
 * pode mexer no que foi enviado).
 */
export const assertEditable = async (id: string, requesterUid: string, opts: { revision?: boolean } = {}) => {
    const found = await EvaluationModel.findById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");

    const selfId = await resolveUserObjectId(requesterUid);
    if (!selfId || !found.evaluatorId || String(found.evaluatorId) !== String(selfId)) {
        throw new ForbiddenError("Você não é o avaliador designado desta avaliação.");
    }
    return { found, ...(await assertEvaluationEditable(found, { external: false, revision: opts.revision })) };
};

export type EvaluationDoc = InstanceType<typeof EvaluationModel>;

/**
 * Guarda de edição sem identidade (quem é o avaliador já foi conferido pelo chamador). Avaliador externo (magic link):
 * não é membro/participante — o convite é a autorização —, e a janela da sessão não se aplica (sem atraso).
 */
export const assertEvaluationEditable = async (found: EvaluationDoc, opts: { external: boolean; revision?: boolean }) => {
    // Avaliação de apresentação não tem evento nem sessão: a guarda é a da apresentação (em andamento + participante).
    let event: EditAccessInput["event"] = null;
    let session: EditAccessInput["session"] = null;
    let startedLate = false;
    let revising = false;
    if (found.contextType === "presentation") {
        const presentation = await loadPresentationEvaluationContext(found.presentationId);
        const memberBlock = getPresentationEvaluationBlock(presentation, String(found.evaluatorId), String(found.projectId));
        // Externo não é participante (o convite é a autorização), mas a vez do projeto vale para ele também.
        const presentationBlock =
            opts.external && memberBlock?.code === "EVALUATOR_NOT_PRESENTATION_MEMBER" && presentation
                ? getPresentationTurnBlock(presentation, String(found.projectId))
                : memberBlock;
        revising = !!opts.revision && canRevisePresentationEvaluation(presentation, found);
        if (presentationBlock) {
            throw presentationBlock.httpStatus === 403
                ? new ForbiddenError(presentationBlock.message, presentationBlock.code)
                : new ConflictError(presentationBlock.message, presentationBlock.code, presentationBlock.details);
        }
    }
    if (found.contextType === "event") {
        if (found.eventId) {
            const doc = await AcademicEventModel.findById(found.eventId).select("status isArchived isDeleted memberIds organizerIds").lean().exec();
            if (!doc || doc.isDeleted) throw new NotFoundError("Evento não encontrado.");
            // Quem saiu (ou foi removido) do evento não edita nem envia mais — vale mesmo que a limpeza das avaliações dele tenha falhado.
            const memberIds = [...(doc.memberIds ?? []), ...(doc.organizerIds ?? [])].map(String);
            event = { status: doc.status, isArchived: doc.isArchived, isMember: opts.external || memberIds.includes(String(found.evaluatorId)), viaInvite: !!found.invite?.inviteId };
        }
        // A janela só importa para quem ainda não começou (a restrição vale para COMEÇAR).
        if (!opts.external && found.formAssignmentId && isNotStartedStatus(found.status)) {
            session = (await loadAvailabilityContext([String(found.formAssignmentId)])).get(String(found.formAssignmentId)) ?? null;
            if (session) startedLate = isLateStart(found.status, session.restricted, session.window);
        }
    }

    // Revisão: a guarda de estado olha a avaliação como "em andamento" (descartada/bloqueada continuam barrando).
    const evaluation = revising
        ? { status: "in_progress" as const, discarded: found.discarded, lockedAt: found.lockedAt, lockReason: found.lockReason }
        : found;
    const block = resolveEvaluationEditBlock({ event, evaluation, session });
    if (block) {
        throw block.httpStatus === 403
            ? new ForbiddenError(block.message, block.code)
            : new ConflictError(block.message, block.code, block.details);
    }
    return { startedLate };
};

/** Quem está agindo: membro (uid) ou externo (nome do convite) — muda só a autoria de activity/socket e o que é exclusivo de membro. */
export type EvaluationActor = { uid: string } | { externalName: string };
const actorUid = (actor: EvaluationActor) => ("uid" in actor ? actor.uid : null);
const actorExternalName = (actor: EvaluationActor) => ("externalName" in actor ? actor.externalName : undefined);

/** Externo não envia arquivo (anexo exige conta): as perguntas `file_upload` saem do form — validação e nota renormalizam sozinhas. */
export const withoutFileUploadQuestions = <T extends { sections?: unknown }>(form: T): T => ({
    ...form,
    sections: ((form.sections ?? []) as { content?: { type?: string; questionType?: string }[] }[]).map((section) => ({
        ...section,
        content: (section.content ?? []).filter((item) => !(item.type === "question" && item.questionType === "file_upload")),
    })),
});

/** O form foi revisado depois que o cliente o carregou: 409 para ele recarregar (as respostas ficam no servidor). */
const assertSameFormRevision = (clientRevision: number, currentRevision: number | null | undefined) => {
    const current = currentRevision ?? 0;
    if (clientRevision !== current) {
        throw new ConflictError(
            "O formulário foi atualizado pela organização. Recarregue para ver a versão nova — suas respostas foram mantidas.",
            "FORM_REVISION_CHANGED",
            { currentRevision: current },
        );
    }
};

type SaveAnswersInput = { answers?: IEvaluationAnswer[]; generalFeedback?: string; formRevision?: number };

export const updateEvaluationAnswersService = async (id: string, requesterUid: string, input: SaveAnswersInput): Promise<Evaluation> => {
    const { found, startedLate } = await assertEditable(id, requesterUid);
    return saveEvaluationAnswers(found, { startedLate, actor: { uid: requesterUid } }, input);
};

/** Autosave já autorizado (`assertEditable`, ou convite externo + `assertEvaluationEditable`). */
export const saveEvaluationAnswers = async (
    found: EvaluationDoc,
    ctx: { startedLate: boolean; actor: EvaluationActor },
    input: SaveAnswersInput,
): Promise<Evaluation> => {
    const id = String(found._id);
    const { startedLate } = ctx;
    const requesterUid = actorUid(ctx.actor);
    if (input.formRevision !== undefined) {
        const form = await FormModel.findById(found.formId).select("revision").lean();
        assertSameFormRevision(input.formRevision, form?.revision);
    }
    if (input.answers) assertAttachmentRefs(found, input.answers);

    const updates: { answers?: IEvaluationAnswer[]; generalFeedback?: string; status?: EvaluationStatus; startedLate?: boolean } = {};
    if (input.answers) updates.answers = mergeAnswers(found.answers, input.answers);
    if (input.generalFeedback !== undefined) updates.generalFeedback = input.generalFeedback;
    // Autosave move status "scheduled"/"available" para "in_progress" — primeiro toque na avaliação.
    if (found.status === "scheduled" || found.status === "available") {
        updates.status = "in_progress";
        if (startedLate) updates.startedLate = true;
    }

    const updated = await EvaluationsRepository.updateEvaluationAnswers(id, updates);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    // 1º toque: o avaliador começou — vira atividade do evento em andamento (o socket do autosave já cobre o resto).
    if (updates.status === "in_progress") {
        void notifyEvaluationChange({
            eventId: found.eventId ? String(found.eventId) : null,
            evaluationId: id,
            projectId: String(found.projectId),
            formId: String(found.formId),
            actingUid: requesterUid,
            externalName: actorExternalName(ctx.actor),
            kind: "evaluation-started",
            subType: "evaluation_answers_saved",
            silent: true,
        });
    }
    // Apresentação: só o 1º toque muda o status do projeto (agendado → em avaliação) — o autosave comum não avisa a sala.
    if (found.presentationId && updates.status === "in_progress") emitPresentationChanged(String(found.presentationId), "evaluation");
    if (found.eventId) {
        // O save já está gravado: falha de socket não pode virar 500 no autosave.
        try {
            emitEvaluationUpdate(String(found.eventId), "evaluation_answers_saved", id, requesterUid ?? "external", out);
        } catch (err) {
            console.error("(updateEvaluationAnswers) Falha ao emitir socket:", err);
        }
    }
    return out;
};

type SubmitAnswersInput = { answers: IEvaluationAnswer[]; generalFeedback?: string; finalGrade?: number; formRevision?: number };

export const submitEvaluationService = async (id: string, requesterUid: string, input: SubmitAnswersInput): Promise<Evaluation> => {
    const { found, startedLate } = await assertEditable(id, requesterUid, { revision: true });
    if (found.contextType === "event") await assertEvaluatorNotInProjectGroup(String(found.projectId), String(found.evaluatorId));
    return submitEvaluationAnswers(found, { startedLate, actor: { uid: requesterUid } }, input);
};

/** Envio já autorizado — validação, nota e notificações iguais para membro e externo (o conflito é checado pelo chamador). */
export const submitEvaluationAnswers = async (
    found: EvaluationDoc,
    ctx: { startedLate: boolean; actor: EvaluationActor },
    input: SubmitAnswersInput,
): Promise<Evaluation> => {
    const id = String(found._id);
    const { startedLate } = ctx;
    const requesterUid = actorUid(ctx.actor);
    const storedForm = await FormModel.findById(found.formId).lean();
    if (!storedForm) throw new NotFoundError("Formulário desta avaliação não foi encontrado.");
    const form = requesterUid ? storedForm : withoutFileUploadQuestions(storedForm);
    // Enviar contra uma versão que o avaliador não viu (ex.: pergunta nova obrigatória) não pode passar em silêncio.
    if (input.formRevision !== undefined) assertSameFormRevision(input.formRevision, form.revision);

    const draftAnswers = mergeAnswers(found.answers, input.answers);
    assertAttachmentRefs(found, draftAnswers);

    // Lógica condicional: o rascunho guarda o que foi respondido, mas só vale o que o avaliador viu no caminho final
    // (resposta de pergunta oculta ou de seção não percorrida é descartada; anexo dela vira órfão e é podado abaixo).
    const { activeQuestionIds } = resolveFormFlow(form.sections, toAnswersByQuestionId(draftAnswers));
    const mergedAnswers = draftAnswers.filter((answer) => activeQuestionIds.has(answer.questionId));

    const missing = findMissingRequiredQuestions(form.sections, mergedAnswers);
    if (missing.length > 0) {
        throw new BadRequestError(
            `Existem ${missing.length} questão(ões) obrigatória(s) sem resposta: ${missing.map((m) => m.question).join(", ")}`,
        );
    }

    const invalid = findInvalidAnswers(form.sections, mergedAnswers);
    if (invalid.length > 0) {
        throw new BadRequestError(
            `Existem ${invalid.length} resposta(s) inválida(s): ${invalid.map((i) => `"${i.question}": ${i.message}`).join(" ")}`,
        );
    }

    // A nota nasce no servidor, por modo (calculada / manual / sem nota) — o cliente só opina no modo manual.
    const grade = resolveSubmissionGrade({ form, answers: mergedAnswers, inputFinalGrade: input.finalGrade });

    // Comentário geral desligado no formulário: o servidor descarta o que veio (ou o rascunho) e grava vazio.
    const allowGeneralComment = form.settings?.evaluation?.allowGeneralComment !== false;

    const updated = await EvaluationsRepository.submitEvaluation(id, {
        answers: mergedAnswers,
        generalFeedback: allowGeneralComment ? (input.generalFeedback ?? found.generalFeedback) : "",
        ...(startedLate ? { startedLate: true } : {}),
        ...grade,
        formRevision: form.revision ?? 0,
    });
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    await pruneUnreferencedAttachments(id, found, mergedAnswers);
    const out = fmt(updated);
    notifyEvaluationChange({
        eventId: found.eventId ? String(found.eventId) : null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid: requesterUid,
        externalName: actorExternalName(ctx.actor),
        kind: "evaluation-completed",
        subType: "evaluation_submitted",
        data: out,
    });
    let result: Evaluation = out;
    if (found.presentationId) {
        // Enviou: o cronômetro da avaliação para (melhor esforço — o envio já está gravado). O estado pausado volta
        // na resposta para a tela de quem enviou parar na hora, mesmo sem o socket.
        const paused = await pauseRunningPresentationTimers(String(found.presentationId), { evaluationIds: [id] }).catch((err) => {
            console.error("(presentation timer) Falha ao pausar no envio:", err);
            return [];
        });
        emitPresentationChanged(String(found.presentationId), "evaluation");
        if (paused[0]) result = { ...out, timer: paused[0].timer } as Evaluation;
    } else if (found.eventId) {
        // Enviou: o cronômetro ENCERRA com o tempo usado (avaliação enviada não retoma). Volta na resposta também.
        const [stopped] = await stopEventEvaluationTimers(String(found.eventId), [id]);
        if (stopped) result = { ...out, timer: stopped.timer } as Evaluation;
    }
    // 1º envio do evento ⇒ conquista "responses" (barato nos envios seguintes: a conquista já está registrada).
    if (requesterUid) void checkMainTaskProgressIfPending(found.eventId ? String(found.eventId) : null, "responses", requesterUid);
    return result;
};

/**
 * "Não compareceu": a gestão marca qualquer avaliação; o PRÓPRIO avaliador marca a dele enquanto pode respondê-la (mesma
 * guarda do autosave — evento em andamento, membro, sem bloqueio, dentro da janela). Só a avaliação dele muda; a gestão
 * é avisada no live e decide pelo resto do grupo. Quem marcou fica gravado (`noShowById`) para o desfazer.
 */
export const markNoShowService = async (id: string, actingUid: string): Promise<Evaluation> => {
    const found = await EvaluationModel.findById(id);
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
        ProjectModel.findOne({ _id: projectId, eventId: event.id, isDeleted: false }).select("name").lean(),
        FormAssignmentRepository.findRawByEvent(event.id).then((all) => all.filter((a) => String(a.projectId) === projectId)),
        EvaluationModel.find({ eventId: event.id, projectId, contextType: "event" }).select("status").lean(),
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
            ? EvaluationModel.updateMany(
                  { _id: { $in: targetIds }, status: { $nin: EVALUATION_TERMINAL_STATUSES } },
                  { $set: { status: "no_show" as EvaluationStatus, noShowById: actingUser?._id ?? null, noShowAt: now } },
              )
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
        const updated = targetIds.length ? (await EvaluationModel.find({ _id: { $in: targetIds } }).lean()).map(fmt) : [];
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
    const found = await EvaluationModel.findById(id);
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

export const lockEvaluationService = async (id: string, actingUid: string): Promise<Evaluation> => {
    const found = await EvaluationModel.findById(id);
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
    const found = await EvaluationModel.findById(id);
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
    const found = await EvaluationModel.findById(id);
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
    const found = await EvaluationModel.findById(id);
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
    const found = await EvaluationModel.findById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    await assertCanManageEvaluation(found, actingUid);
    if (found.status !== "completed" || !found.generalFeedback?.trim()) {
        throw new BadRequestError("Só dá para esconder o comentário de uma avaliação enviada com comentário.");
    }

    const updated = await EvaluationsRepository.setPublicFeedbackHidden(id, hidden);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");
    return fmt(updated);
};

export const EvaluationService = {
    bulkCreateEvaluationsForEvent,
    createEvaluationsForProject,
    syncEvaluationsAfterAssignmentEdit,
    listMyEvaluationsService,
    listEventEvaluationsForManagementService,
    getEvaluationsOverviewSummaryService,
    getEvaluationByIdService,
    updateEvaluationAnswersService,
    submitEvaluationService,
    markNoShowService,
    lockEvaluationService,
    unlockEvaluationService,
    discardEvaluationService,
    restoreDiscardedEvaluationService,
    setPublicFeedbackHiddenService,
};
