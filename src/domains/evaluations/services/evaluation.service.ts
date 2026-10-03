import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { EvaluationModel } from "../models/evaluation.model";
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
import { emitToRoom } from "@resources/socket/utils/emit";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import {
    Evaluation,
    EvaluationListItem,
    EvaluationRoundSummary,
    EvaluationsOverviewSummary,
} from "@app-types/features/evaluation/evaluation.types";
import {
    EVALUATION_TERMINAL_STATUSES,
    EvaluationContextType,
    EvaluationStatus,
    IEvaluationAnswer,
} from "@app-types/models/evaluation.model.types";
import { EventEvaluationSettings } from "@app-types/features/event/event.settings.types";
import { findMissingRequiredQuestions } from "../utils/scoring/scoreCalculator";
import { resolveSubmissionGrade } from "../utils/scoring/submissionGrade.helper";
import {
    AvailabilityReason,
    SessionWindow,
    deriveEvaluationStatus,
    evaluateAvailability,
    isNotStartedStatus,
} from "../utils/evaluationAvailability.helper";
import { formatEventDateTime } from "@domains/events/helpers/eventDateFormat.helper";
import { evaluatorSocketRoom, toEvaluationProgressSummary } from "../utils/evaluationSocketPayload.helper";
import { EvaluationEventState, getEvaluationDiscardEventBlock, getEvaluationEventBlock } from "../utils/evaluationEventGuard.helper";
import { getEvaluationEditBlock } from "../utils/evaluationStateGuard.helper";
import { toEvaluatorView } from "../utils/evaluationVisibility.helper";
import { conflictKey } from "../utils/evaluatorConflict.helper";
import { assertEvaluatorNotInProjectGroup, loadConflictedPairs } from "./evaluatorConflict.service";
import { TransitionBlock, decideDiscard, decideLock, decideNoShow, decideRestore, decideUnlock } from "../utils/evaluationTransition.helper";
import { notifyEvaluationReopened } from "./evaluationNotifications.service";

const fmt = (doc: unknown): Evaluation => formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as Evaluation;

type AvailabilityContext = Map<string, { restricted: boolean; window: SessionWindow | null }>;

/**
 * Flag de restrição + janela da sessão de cada vínculo, em lote (3 queries, não 1 por avaliação). Vínculo sem
 * sessão fica com `window: null` (nada a restringir). Base da disponibilidade derivada (plano 2.D).
 */
const loadAvailabilityContext = async (formAssignmentIds: string[]): Promise<AvailabilityContext> => {
    const ids = Array.from(new Set(formAssignmentIds));
    const context: AvailabilityContext = new Map();
    if (ids.length === 0) return context;

    const [assignments, sessionAssignments] = await Promise.all([
        FormAssignmentRepository.findRestrictionByIds(ids),
        ProjectSessionAssignmentRepository.findByFormAssignmentIds(ids),
    ]);
    const sessions = sessionAssignments.length
        ? await EventSessionRepository.findByIds(sessionAssignments.map((sa) => sa.eventSessionId))
        : [];
    const sessionById = new Map(sessions.map((session: any) => [String(session._id), session]));
    const sessionByAssignmentId = new Map(
        sessionAssignments.map((sa) => [String(sa.formAssignmentId), sessionById.get(String(sa.eventSessionId))]),
    );

    for (const assignment of assignments) {
        const session = sessionByAssignmentId.get(String(assignment._id));
        context.set(String(assignment._id), {
            restricted: assignment.restrictedToSessionPeriod ?? true,
            window: session ? { startsAt: session.startsAt, endsAt: session.endsAt } : null,
        });
    }
    return context;
};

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

const availabilityBlockedMessage = (reason: AvailabilityReason, window: SessionWindow) =>
    reason === "before_session"
        ? `Esta avaliação só abre quando a sessão começar (${formatEventDateTime(window.startsAt)}).`
        : `A sessão desta avaliação terminou em ${formatEventDateTime(window.endsAt)} e a avaliação não foi iniciada — fale com um organizador.`;

/**
 * Formata a página de evaluations e resolve, em lote (3 queries por página,
 * não por item), `projectName`/`evaluatorName`/`formTitle` — só as listagens
 * usam; `GET /evaluations/:id` e o resto continuam devolvendo `fmt` puro.
 */
const fmtWithDisplayNames = async (docs: unknown[]): Promise<EvaluationListItem[]> => {
    const rows = docs as {
        projectId: Types.ObjectId;
        evaluatorId: Types.ObjectId;
        formId: Types.ObjectId;
        status: EvaluationStatus;
        formAssignmentId?: Types.ObjectId;
    }[];
    const uniqueIds = (pick: (row: (typeof rows)[number]) => Types.ObjectId | undefined) =>
        Array.from(new Set(rows.map((row) => pick(row)).filter(Boolean).map(String)));

    const [projects, evaluators, forms, derivedStatuses] = await Promise.all([
        ProjectModel.find({ _id: { $in: uniqueIds((r) => r.projectId) } }).select("name").lean().exec(),
        UserModel.find({ _id: { $in: uniqueIds((r) => r.evaluatorId) } }).select("name").lean().exec(),
        FormModel.find({ _id: { $in: uniqueIds((r) => r.formId) } }).select("title").lean().exec(),
        deriveStatuses(rows),
    ]);
    const projectNames = new Map(projects.map((p) => [String(p._id), p.name]));
    const evaluatorNames = new Map(evaluators.map((u) => [String(u._id), u.name]));
    const formTitles = new Map(forms.map((f) => [String(f._id), f.title]));

    return docs.map((doc, index) => ({
        ...fmt(doc),
        status: derivedStatuses[index],
        projectName: projectNames.get(String(rows[index].projectId)) ?? null,
        evaluatorName: evaluatorNames.get(String(rows[index].evaluatorId)) ?? null,
        formTitle: formTitles.get(String(rows[index].formId)) ?? null,
    }));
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
 * Status inicial calculado na criação (bulk-create do 4.1 ou abertura de
 * round do 4.2) — `available` se fora da restrição de sessão ou dentro da
 * janela da EventSession vinculada, `scheduled` caso contrário.
 */
const computeInitialStatus = (
    restrictedToSessionPeriod: boolean,
    sessionWindow?: { startsAt: Date; endsAt: Date } | null,
): EvaluationStatus => {
    return evaluateAvailability(restrictedToSessionPeriod, sessionWindow).open ? "available" : "scheduled";
};

const EVALUATION_ACTIVITY_MESSAGE: Record<
    | "evaluation-completed"
    | "evaluation-locked"
    | "evaluation-unlocked"
    | "evaluation-reopened"
    | "evaluation-discarded"
    | "evaluation-discard-restored"
    | "evaluation-no-show"
    | "evaluation-round-opened",
    (projectName: string, formTitle: string, extra?: string) => string
> = {
    "evaluation-completed": (projectName, formTitle) => `Avaliação de "${formTitle}" para "${projectName}" foi concluída.`,
    "evaluation-locked": (projectName, formTitle) => `Avaliação de "${formTitle}" para "${projectName}" foi bloqueada.`,
    "evaluation-unlocked": (projectName, formTitle) => `Avaliação de "${formTitle}" para "${projectName}" foi desbloqueada.`,
    "evaluation-reopened": (projectName, formTitle) => `Avaliação de "${formTitle}" para "${projectName}" foi reaberta para edição.`,
    "evaluation-discarded": (projectName, formTitle) => `Avaliação de "${formTitle}" para "${projectName}" foi descartada da consolidação.`,
    "evaluation-discard-restored": (projectName, formTitle) => `Avaliação de "${formTitle}" para "${projectName}" voltou à consolidação.`,
    "evaluation-no-show": (projectName, formTitle) => `Avaliador marcado como ausente em "${formTitle}" para "${projectName}".`,
    "evaluation-round-opened": (projectName, formTitle, extra) =>
        `Novo round (${extra}) aberto em "${formTitle}" para "${projectName}".`,
};

/**
 * Socket de uma mudança de avaliação. A room `event:{id}` recebe só o RESUMO de andamento (sem respostas, nota ou
 * comentário — ver `evaluationSocketPayload.helper`); o payload completo vai apenas ao próprio avaliador
 * (`evaluation:updated`), para sincronizar abas/dispositivos e reagir a bloqueio/desbloqueio.
 */
const emitEvaluationUpdate = (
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
        emitToRoom(getSocketIO(), evaluatorSocketRoom(evaluation.evaluatorId), "evaluation:updated", toEvaluatorView(evaluation));
    }
    // Painel agregado (coalescido em 2 s): qualquer mudança de avaliação — inclusive o autosave — pode mexer nos contadores.
    scheduleEventProgress(eventId);
};

const notifyEvaluationChange = async (opts: {
    /** null = contextType "presentation" (Fase C) — sem EventActivity/room de socket definida ainda pra esse caso. */
    eventId: string | null;
    evaluationId: string;
    projectId: string;
    formId: string;
    actingUid?: string | null;
    kind: keyof typeof EVALUATION_ACTIVITY_MESSAGE;
    subType: EventResourceSubType;
    data?: Evaluation | Evaluation[];
    extraMessage?: string;
}) => {
    if (!opts.eventId) return;
    try {
        const [project, form, actingUser] = await Promise.all([
            ProjectModel.findById(opts.projectId).select("name").lean(),
            FormModel.findById(opts.formId).select("title").lean(),
            opts.actingUid ? userRepo.findUserByUid(opts.actingUid) : null,
        ]);
        const actor = actingUser ? buildActivityActor(actingUser) : undefined;

        await recordEventActivity({
            eventId: opts.eventId,
            kind: opts.kind as EventActivityKind,
            scope: "evaluation",
            message: EVALUATION_ACTIVITY_MESSAGE[opts.kind](project?.name ?? "", form?.title ?? "", opts.extraMessage),
            entity: { type: "evaluation", label: form?.title ?? "" },
            actor,
            resources: { projectId: opts.projectId, formId: opts.formId, evaluationId: opts.evaluationId },
        });

        emitEvaluationUpdate(opts.eventId, opts.subType, opts.evaluationId, actor?.id ?? opts.actingUid ?? "system", opts.data);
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

/** Monta os payloads de Evaluation de 1 FormAssignment pra 1 round — compartilhado entre bulk-create (4.1) e abertura de round (4.2). */
const buildEvaluationPayloadsForAssignment = (
    eventId: string,
    assignment: { _id: Types.ObjectId; formId: Types.ObjectId; projectId: Types.ObjectId; restrictedToSessionPeriod: boolean; gradedEvaluators: any[] },
    round: number,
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
        round,
        answers: [],
        status,
        scheduledAt: evaluator.scheduledAt ?? null,
    }));
};

/**
 * Materializa as Evaluations (round 1) dos vínculos dados — compartilhado pelo bulk do `event-start` e pela
 * publicação de projeto em evento já `in_progress`. Idempotente: o índice único (formAssignmentId, evaluatorId,
 * round) descarta silenciosamente qualquer duplicata (reentrância do job, republicação).
 */
const materializeEvaluationsForAssignments = async (
    eventId: string,
    assignments: Awaited<ReturnType<typeof FormAssignmentRepository.findRawByEvent>>,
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
            1,
            eventSession ? { startsAt: eventSession.startsAt, endsAt: eventSession.endsAt } : null,
            isIneligible,
        );
    });

    const created = await EvaluationsRepository.createManyEvaluations(payloads);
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
    const result = await EvaluationModel.updateMany(
        { eventId, status: { $nin: EVALUATION_TERMINAL_STATUSES } },
        { $set: { status: "not_evaluated" } },
    ).exec();
    return { finalizedCount: result.modifiedCount };
};

/**
 * Corolário do bulk-create acima: se um projeto é PUBLICADO depois que o evento já virou `in_progress` (projeto
 * criado com o evento no ar, ou despublicado e republicado), o gatilho `event-start` já passou e nunca geraria as
 * Evaluations dele. Chamado por `publishProjectService` logo após publicar. Vínculos só existem em projeto
 * despublicado (criar/editar/remover vínculo é barrado em projeto publicado), então este é o único gatilho
 * necessário pós-start. Idempotente: republicar não duplica nem mexe nas avaliações já iniciadas.
 */
export const createEvaluationsForProject = async (
    eventId: string,
    projectId: string,
): Promise<{ createdCount: number }> => {
    const [event, isPublished] = await Promise.all([
        AcademicEventModel.findById(eventId).select("status").lean(),
        ProjectModel.exists({ _id: projectId, isPublished: true, isDeleted: false }),
    ]);
    if (!event || (event as any).status !== "in_progress" || !isPublished) return { createdCount: 0 };

    const assignments = await FormAssignmentRepository.findByProject(projectId);
    return materializeEvaluationsForAssignments(eventId, assignments);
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

export interface ListMyEvaluationsOpts {
    requesterUid: string;
    eventId?: string;
    presentationId?: string;
    projectId?: string;
    formAssignmentId?: string;
    contextType?: EvaluationContextType;
    status?: EvaluationStatus;
    round?: number;
    page: number;
    limit: number;
}

/** `GET /evaluations/mine` — cross-evento e (Fase C) cross-apresentação, sempre escopado ao próprio avaliador. */
export const listMyEvaluationsService = async (opts: ListMyEvaluationsOpts) => {
    const selfId = await resolveUserObjectId(opts.requesterUid);
    if (!selfId) throw new NotFoundError("Usuário não encontrado.");

    const result = await EvaluationsRepository.findEvaluationsPaged({
        evaluatorId: String(selfId),
        eventId: opts.eventId,
        presentationId: opts.presentationId,
        projectId: opts.projectId,
        formAssignmentId: opts.formAssignmentId,
        contextType: opts.contextType,
        status: opts.status,
        round: opts.round,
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
    round?: number;
    page: number;
    limit: number;
}

/**
 * `GET /events/:eventId/evaluations` — visão de gestão de TODAS as
 * evaluations de 1 evento. Gate de permissão (`canManageEvaluations` ou
 * organizador) já é feito na rota (`requireEventPermission`), não aqui.
 */
export const listEventEvaluationsForManagementService = async (opts: ListEventEvaluationsForManagementOpts) => {
    const result = await EvaluationsRepository.findEvaluationsPaged({
        eventId: opts.eventId,
        evaluatorId: opts.evaluatorId,
        projectId: opts.projectId,
        formAssignmentId: opts.formAssignmentId,
        status: opts.status,
        round: opts.round,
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

    const selfId = await resolveUserObjectId(requesterUid);
    const isSelf = !!selfId && String(found.evaluatorId) === String(selfId);
    if (!isSelf) {
        await assertCanManageEvaluation(found, requesterUid);
    }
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
const throwIfEventBlocksDiscard = (event: EvaluationEventState) => {
    const block = getEvaluationDiscardEventBlock(event);
    if (block) throw new ConflictError(block.message, block.code, { eventStatus: event.status ?? null });
};

const assertEventAcceptsEvaluations = async (eventId: unknown, evaluatorId: unknown) => {
    const event = await AcademicEventModel.findById(eventId).select("status isArchived isDeleted memberIds organizerIds").lean().exec();
    if (!event || event.isDeleted) throw new NotFoundError("Evento não encontrado.");
    throwIfEventBlocksEvaluations(event);

    // Quem saiu (ou foi removido) do evento não edita nem envia mais — vale mesmo que a limpeza das avaliações dele tenha falhado.
    const memberIds = [...(event.memberIds ?? []), ...(event.organizerIds ?? [])].map(String);
    if (!memberIds.includes(String(evaluatorId))) {
        throw new ForbiddenError("Você não é mais membro deste evento — não é possível editar ou enviar avaliações.", "EVALUATOR_NOT_EVENT_MEMBER");
    }
};

/** Garante que quem está editando (autosave/submit) é o próprio avaliador designado, que não está bloqueada e que o evento ainda aceita edição. */
const assertEditable = async (id: string, requesterUid: string) => {
    const found = await EvaluationModel.findById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");

    const selfId = await resolveUserObjectId(requesterUid);
    if (!selfId || String(found.evaluatorId) !== String(selfId)) {
        throw new ForbiddenError("Você não é o avaliador designado desta avaliação.");
    }
    // Avaliação de apresentação (Fase C) não tem evento. Vem antes do lock: "evento encerrado" é a causa real.
    if (found.contextType === "event" && found.eventId) await assertEventAcceptsEvaluations(found.eventId, found.evaluatorId);

    // Status terminal (já enviada / ausente / prazo vencido) ou descartada: imutável para o avaliador — reabrir é ação do organizador.
    const stateBlock = getEvaluationEditBlock(found);
    if (stateBlock) throw new ConflictError(stateBlock.message, stateBlock.code, { status: found.status });

    // Trava independente do status — bloqueia mesmo que o status normalmente permita edição.
    if (found.lockedAt) {
        throw new ConflictError("Avaliação bloqueada — peça a um organizador/gerente para desbloquear.");
    }

    // A janela da sessão só impede COMEÇAR (scheduled/available): quem já iniciou (in_progress) termina
    // depois que ela fecha. Avaliações sem sessão vinculada não têm janela (window null → aberta).
    if (found.contextType === "event" && found.formAssignmentId && isNotStartedStatus(found.status)) {
        const entry = (await loadAvailabilityContext([String(found.formAssignmentId)])).get(String(found.formAssignmentId));
        const availability = entry ? evaluateAvailability(entry.restricted, entry.window) : null;
        if (entry?.window && availability && !availability.open && availability.reason) {
            throw new ConflictError(
                availabilityBlockedMessage(availability.reason, entry.window),
                "EVALUATION_OUTSIDE_SESSION",
                {
                    reason: availability.reason,
                    sessionStartsAt: entry.window.startsAt.toISOString(),
                    sessionEndsAt: entry.window.endsAt.toISOString(),
                },
            );
        }
    }
    return found;
};

export const updateEvaluationAnswersService = async (
    id: string,
    requesterUid: string,
    input: { answers?: IEvaluationAnswer[]; generalFeedback?: string },
): Promise<Evaluation> => {
    const found = await assertEditable(id, requesterUid);

    const updates: { answers?: IEvaluationAnswer[]; generalFeedback?: string; status?: EvaluationStatus } = {};
    if (input.answers) updates.answers = mergeAnswers(found.answers, input.answers);
    if (input.generalFeedback !== undefined) updates.generalFeedback = input.generalFeedback;
    // Autosave move status "scheduled"/"available" para "in_progress" — primeiro toque na avaliação.
    if (found.status === "scheduled" || found.status === "available") updates.status = "in_progress";

    const updated = await EvaluationsRepository.updateEvaluationAnswers(id, updates);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    // eventId ausente (contextType "presentation", Fase C) — sem room de socket definida ainda pra esse caso.
    if (found.eventId) {
        // O save já está gravado: falha de socket não pode virar 500 no autosave.
        try {
            emitEvaluationUpdate(String(found.eventId), "evaluation_answers_saved", id, requesterUid, out);
        } catch (err) {
            console.error("(updateEvaluationAnswers) Falha ao emitir socket:", err);
        }
    }
    return out;
};

export const submitEvaluationService = async (
    id: string,
    requesterUid: string,
    input: { answers: IEvaluationAnswer[]; generalFeedback?: string; finalGrade?: number },
): Promise<Evaluation> => {
    const found = await assertEditable(id, requesterUid);
    if (found.contextType === "event") await assertEvaluatorNotInProjectGroup(String(found.projectId), String(found.evaluatorId));

    const form = await FormModel.findById(found.formId).lean();
    if (!form) throw new NotFoundError("Formulário desta avaliação não foi encontrado.");

    const mergedAnswers = mergeAnswers(found.answers, input.answers);

    const missing = findMissingRequiredQuestions(form.sections, mergedAnswers);
    if (missing.length > 0) {
        throw new BadRequestError(
            `Existem ${missing.length} questão(ões) obrigatória(s) sem resposta: ${missing.map((m) => m.question).join(", ")}`,
        );
    }

    // A nota nasce no servidor, por modo (calculada / manual / sem nota) — o cliente só opina no modo manual.
    const grade = resolveSubmissionGrade({ form, answers: mergedAnswers, inputFinalGrade: input.finalGrade });

    const updated = await EvaluationsRepository.submitEvaluation(id, {
        answers: mergedAnswers,
        generalFeedback: input.generalFeedback ?? found.generalFeedback,
        ...grade,
    });
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    notifyEvaluationChange({
        eventId: found.eventId ? String(found.eventId) : null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid: requesterUid,
        kind: "evaluation-completed",
        subType: "evaluation_submitted",
        data: out,
    });
    return out;
};

export const markNoShowService = async (id: string, actingUid: string): Promise<Evaluation> => {
    const found = await EvaluationModel.findById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    throwIfEventBlocksEvaluations(await assertCanManageEvaluation(found, actingUid));
    throwIfBlocked(decideNoShow(found), found.status);

    const updated = await EvaluationsRepository.setEvaluationNoShow(id);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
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
 * `decideUnlock`. Reabrir limpa a nota e avisa o avaliador (#17).
 */
export const unlockEvaluationService = async (id: string, actingUid: string): Promise<Evaluation> => {
    const found = await EvaluationModel.findById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    const event = await assertCanManageEvaluation(found, actingUid);
    throwIfEventBlocksEvaluations(event);

    const decision = decideUnlock(found);
    if (!decision.ok) throwIfBlocked(decision, found.status);
    const reopenTo = decision.ok ? decision.reopenTo : null;

    const updated = await EvaluationsRepository.unlockEvaluation(id, reopenTo ?? undefined);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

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
    if (reopened) {
        void notifyEvaluationReopened({
            evaluation: {
                id,
                evaluatorId: String(found.evaluatorId),
                projectId: String(found.projectId),
                formId: String(found.formId),
            },
            event: { id: String(event.id), name: event.name },
            reopenedAt: new Date(),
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

/**
 * Abre round N+1 pra 1 FormAssignment (4.2) — só permitido quando todas as
 * Evaluations do round vigente estão em status terminal, e respeitando o
 * teto `EventEvaluationSettings.multipleRounds` (undefined = ilimitado).
 */
export const openRoundService = async (
    eventId: string,
    projectId: string,
    formAssignmentId: string,
    actingUid: string,
    evaluationSettings: EventEvaluationSettings | undefined,
): Promise<Evaluation[]> => {
    const assignment = await FormAssignmentRepository.findById(formAssignmentId);
    if (!assignment || String(assignment.eventId) !== eventId || String(assignment.projectId) !== projectId) {
        throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento/projeto.");
    }

    const currentRound = await EvaluationsRepository.findLatestRoundByFormAssignment(formAssignmentId);
    if (currentRound === 0) {
        throw new BadRequestError("Este vínculo ainda não tem nenhuma avaliação criada.");
    }

    const cap = evaluationSettings?.multipleRounds;
    if (cap !== undefined && currentRound >= cap) {
        throw new ConflictError(`Limite de rounds atingido para este vínculo (máximo ${cap}).`);
    }

    const pendingCount = await EvaluationsRepository.countNonTerminalByFormAssignmentAndRound(
        formAssignmentId,
        currentRound,
    );
    if (pendingCount > 0) {
        const pending = await EvaluationsRepository.findEvaluationsByFormAssignmentAndRound(formAssignmentId, currentRound);
        const pendingIds = pending.filter((e) => !EVALUATION_TERMINAL_STATUSES.includes(e.status)).map((e) => String(e._id));
        throw new ConflictError(
            `Ainda há ${pendingIds.length} avaliação(ões) pendente(s) no round ${currentRound}: ${pendingIds.join(", ")}`,
        );
    }

    const sessionAssignment = await ProjectSessionAssignmentRepository.findByFormAssignmentId(formAssignmentId);
    const eventSession = sessionAssignment
        ? await EventSessionRepository.findById(String(sessionAssignment.eventSessionId))
        : null;

    const newRound = currentRound + 1;
    const payloads = buildEvaluationPayloadsForAssignment(
        eventId,
        assignment as any,
        newRound,
        eventSession ? { startsAt: eventSession.startsAt, endsAt: eventSession.endsAt } : null,
        await loadEvaluatorEligibility(eventId, [assignment as any]),
    );

    const created = await EvaluationsRepository.createManyEvaluations(payloads);
    const out = created.map(fmt);

    notifyEvaluationChange({
        eventId,
        evaluationId: String(assignment._id),
        projectId,
        formId: String(assignment.formId),
        actingUid,
        kind: "evaluation-round-opened",
        subType: "evaluation_round_opened",
        data: out,
        extraMessage: String(newRound),
    });

    return out;
};

export const listRoundsService = async (formAssignmentId: string): Promise<EvaluationRoundSummary[]> => {
    const rows = await EvaluationsRepository.aggregateRoundsSummaryByFormAssignment(formAssignmentId);
    const currentRound = rows.length > 0 ? Math.max(...rows.map((r) => r._id as number)) : 0;

    return rows.map((r) => ({
        round: r._id,
        total: r.total,
        completed: r.completed,
        notEvaluated: r.notEvaluated,
        noShow: r.noShow,
        pending: r.total - r.completed - r.notEvaluated - r.noShow,
        isCurrent: r._id === currentRound,
    }));
};

export const EvaluationService = {
    bulkCreateEvaluationsForEvent,
    createEvaluationsForProject,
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
    openRoundService,
    listRoundsService,
};
