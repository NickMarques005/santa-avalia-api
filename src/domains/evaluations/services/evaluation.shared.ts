import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { EvaluationsRepository, type EvaluationScopeFilter, type FindEvaluationsPagedOpts } from "../repositories/evaluations.repository";
import { escapeRegex } from "@domains/users/helpers/format.helper";
import { toEvaluationTimerView } from "../utils/evaluationTimer.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import formatEntityId from "@utils/helpers/format/formatEntityId.helper";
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
import { Evaluation, EvaluationListItem } from "@app-types/features/evaluation/evaluation.types";
import { EvaluationContextType, EvaluationStatus, IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { markResultStale } from "./consolidation.service";
import { countAnsweredQuestions, countFormQuestions, resolveEventEndIso } from "../utils/evaluationListItem.helper";
import { deriveEvaluationStatus, evaluateAvailability, isNotStartedStatus } from "../utils/evaluationAvailability.helper";
import { evaluatorSocketRoom, toEvaluationProgressSummary } from "../utils/evaluationSocketPayload.helper";
import { EvaluationEventState, getEvaluationDiscardEventBlock, getEvaluationEventBlock } from "../utils/evaluationEventGuard.helper";
import { toEvaluatorView } from "../utils/evaluationVisibility.helper";
import { conflictKey } from "../utils/evaluatorConflict.helper";
import { loadConflictedPairs } from "./evaluatorConflict.service";
import { TransitionBlock } from "../utils/evaluationTransition.helper";
import { attachmentStorageService } from "@resources/storage/services/attachmentStorage.service";
import { evaluationAttachmentKey, findInvalidAttachmentRefs, findUnreferencedAttachments } from "../utils/attachments/evaluationAttachment.helper";
import * as projectRepo from "@domains/projects/repositories/project.repository";
import * as formRepo from "@domains/forms/repositories/form.repository";
import * as eventRepo from "@domains/events/repositories/eventCore.repository";
import { loadAvailabilityContext } from "./availabilityContext.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { recordAllEvaluationsCompletedIfDone } from "./evaluationLiveActivity.service";
import { externalEvaluatorNameOf, isExternalEvaluation, isInvitedAccountEvaluation } from "../utils/evaluatorIdentity.helper";
import { notifyLiveEvent } from "@domains/events/services/eventLiveNotifications.service";

/** Avaliação para o cliente: o cronômetro sai já calculado (rodando? quanto passou?) — a tela não depende do próprio relógio. */
export const fmt = (doc: unknown): Evaluation => {
    const out = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as Evaluation;
    if (out.timer !== undefined) out.timer = toEvaluationTimerView(out.timer as never);
    return out;
};

/**
 * Status efetivo de cada avaliação NESTE instante: `scheduled`/`available` são recalculados a partir da janela
 * da sessão (o valor persistido só vale no momento da criação e nenhum job o atualiza); os demais status
 * são fatos já gravados e passam intactos. Não persiste nada.
 */
export const deriveStatuses = async (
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
export const fmtWithDisplayNames = async (docs: unknown[]): Promise<EvaluationListItem[]> => {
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
        projectRepo.findProjectsByIdsSelect(uniqueIds((r) => r.projectId), "name image.url"),
        userRepo.findUsersByIdsSelect(uniqueIds((r) => r.evaluatorId), "name avatar"),
        formRepo.findFormsByIdsSelect(uniqueIds((r) => r.formId), "title sections theme.color settings.evaluation.scoringMode formSnapshot.url"),
        eventRepo.findEventsByIdsSelect(uniqueIds((r) => r.eventId), "name effectiveEndAt extendedEndAt"),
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
export const mergeAnswers = (existing: IEvaluationAnswer[], incoming: IEvaluationAnswer[]): IEvaluationAnswer[] => {
    const byQuestionId = new Map(existing.map((a) => [a.questionId, a]));
    for (const answer of incoming) {
        byQuestionId.set(answer.questionId, answer);
    }
    return Array.from(byQuestionId.values());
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
    /** null = contextType "presentation" — sem EventActivity/room de socket definida ainda pra esse caso. */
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
            projectRepo.findProjectByIdSelect(opts.projectId, "name"),
            formRepo.findFormByIdSelect(opts.formId, "title"),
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
export type IsEvaluatorIneligible = (projectId: unknown, evaluatorId: unknown) => boolean;

/**
 * Quem não pode receber avaliação, em lote (2 consultas): (a) não é mais membro do evento — a limpeza ao remover
 * membro é best-effort e a materialização não pode recriar o que ela apagou; (b) é integrante do grupo do projeto
 * (conflito de interesse). Barrar aqui vale mesmo para vínculos anteriores à regra de criação.
 */
export const loadEvaluatorEligibility = async (
    eventId: string,
    assignments: { projectId: unknown; gradedEvaluators?: { userId: unknown }[] }[],
): Promise<IsEvaluatorIneligible> => {
    const [event, conflicts] = await Promise.all([
        eventRepo.findEventByIdSelect(eventId, "memberIds organizerIds"),
        loadConflictedPairs(assignments),
    ]);
    const memberIds = event ? new Set([...(event.memberIds ?? []), ...(event.organizerIds ?? [])].map(String)) : null;
    return (projectId, evaluatorId) =>
        (memberIds !== null && !memberIds.has(String(evaluatorId))) || conflicts.has(conflictKey(String(projectId), String(evaluatorId)));
};

/**
 * Checa se `actingUid` pode gerenciar (lock/unlock/no-show/ver de terceiro)
 * uma Evaluation que não é dele — carrega o evento a partir da própria Evaluation, sem depender de `:eventId`
 * na rota (rotas de ação individual são flat, `/evaluations/...`).
 * Organizador do evento passa em qualquer permissão (checkEventPermission).
 */
export const assertCanManageEvaluation = async (
    evaluation: { contextType: EvaluationContextType; eventId?: Types.ObjectId | null },
    actingUid: string,
) => {
    if (evaluation.contextType !== "event" || !evaluation.eventId) {
        // Apresentação não gera Evaluation com esse contextType.
        throw new BadRequestError("Gestão de avaliação de apresentação ainda não implementada.");
    }
    const event = await getEventWithMembers(String(evaluation.eventId));
    if (!event) throw new NotFoundError("Evento não encontrado.");
    if (!checkEventPermission(event, actingUid, "canManageEvaluations")) {
        throw new ForbiddenError("Sem permissão para gerenciar esta avaliação.");
    }
    return event;
};

/** Cada arquivo citado numa resposta `file_upload` precisa ser um anexo desta avaliação, da mesma questão. */
export const assertAttachmentRefs = (found: { attachments?: unknown }, answers: IEvaluationAnswer[]) => {
    const invalid = findInvalidAttachmentRefs(answers, (found.attachments ?? []) as { id: string; questionId: string }[]);
    if (invalid.length > 0) throw new BadRequestError("Há arquivo anexado que não pertence a esta avaliação.");
};

/** No envio, apaga os anexos que nenhuma resposta cita (enviados e depois trocados/removidos). Best-effort: não derruba o envio. */
export const pruneUnreferencedAttachments = async (
    id: string,
    found: { attachments?: unknown },
    answers: IEvaluationAnswer[],
) => {
    const orphans = findUnreferencedAttachments(answers, (found.attachments ?? []) as { id: string; mimeType: string }[]);
    if (orphans.length === 0) return;
    try {
        await EvaluationsRepository.pullEvaluationAttachments(id, orphans.map((item) => item.id));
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
export const resolveStatusFilter = async (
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
export const resolveEvaluationSearch = async (
    term: string | undefined,
    opts: { eventId?: string; byEvaluator: boolean },
): Promise<Pick<FindEvaluationsPagedOpts, "search">> => {
    const trimmed = term?.trim().slice(0, 100);
    if (!trimmed) return {};
    const regex = new RegExp(escapeRegex(trimmed), "i");
    const [projects, users] = await Promise.all([
        projectRepo.findProjectIdsByName(regex, { eventId: opts.eventId, limit: SEARCH_ID_CAP }),
        opts.byEvaluator ? userRepo.findUserIdsByName(regex, SEARCH_ID_CAP) : Promise.resolve([]),
    ]);
    return {
        search: {
            projectIds: projects.map((project) => project._id as Types.ObjectId),
            evaluatorIds: users.map((user) => user._id as Types.ObjectId),
            externalName: opts.byEvaluator ? regex : null,
        },
    };
};

/** Só um evento em andamento aceita autosave/envio e ações de gestão (lock/unlock/no-show) — ver `getEvaluationEventBlock`. */
export const throwIfEventBlocksEvaluations = (event: EvaluationEventState) => {
    const block = getEvaluationEventBlock(event);
    if (block) throw new ConflictError(block.message, block.code, { eventStatus: event.status ?? null });
};

/** Aplica o veredito das transições puras (`evaluationTransition.helper`): bloqueio ⇒ 409 com código e o status atual. */
export const throwIfBlocked = (decision: { ok: true } | TransitionBlock | { ok: true; reopenTo: EvaluationStatus | null }, status: EvaluationStatus) => {
    if (!decision.ok) throw new ConflictError(decision.message, decision.code, { status });
};

/** Descartar/restaurar também vale com o evento já encerrado (correção do organizador sobre o resultado) — ver `getEvaluationDiscardEventBlock`. */
export const throwIfEventBlocksDiscard = (event: EvaluationEventState & { lifecycle?: { resultsPublishedAt?: Date | string | null } | null }) => {
    const block = getEvaluationDiscardEventBlock({ ...event, resultsPublishedAt: event.lifecycle?.resultsPublishedAt ?? event.resultsPublishedAt });
    if (block) throw new ConflictError(block.message, block.code, { eventStatus: event.status ?? null });
};

/** O form foi revisado depois que o cliente o carregou: 409 para ele recarregar (as respostas ficam no servidor). */
export const assertSameFormRevision = (clientRevision: number, currentRevision: number | null | undefined) => {
    const current = currentRevision ?? 0;
    if (clientRevision !== current) {
        throw new ConflictError(
            "O formulário foi atualizado pela organização. Recarregue para ver a versão nova — suas respostas foram mantidas.",
            "FORM_REVISION_CHANGED",
            { currentRevision: current },
        );
    }
};

export type SaveAnswersInput = { answers?: IEvaluationAnswer[]; generalFeedback?: string; formRevision?: number };

export type SubmitAnswersInput = { answers: IEvaluationAnswer[]; generalFeedback?: string; finalGrade?: number; formRevision?: number };
