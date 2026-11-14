import { Types } from "mongoose";
import { ExternalEvaluatorInviteModel } from "../models/externalEvaluatorInvite.model";
import {
    deriveInviteStatus,
    InviteTargetPair,
    loadEventInvitePairs,
    loadPresentationInvitePairs,
    pairKey,
    resolveInviteTargets,
} from "./externalInvite.service";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { withFormRevisionPause } from "@domains/evaluations/repositories/evaluations.repository";
import {
    assertEvaluationEditable,
    EvaluationDoc,
    saveEvaluationAnswers,
    submitEvaluationAnswers,
    withoutFileUploadQuestions,
} from "@domains/evaluations/services/evaluation.service";
import { resolveEvaluationEditBlock } from "@domains/evaluations/utils/evaluationEditAccess.helper";
import { buildEvaluationFormView } from "@domains/evaluations/utils/evaluationDetail.helper";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { getPresentationTurnBlock, isPresentationProjectReleased, type PresentationTurnState } from "@domains/presentations/helpers/presentationEvaluationAccess.helper";
import { PresentationProjectModel } from "@domains/presentations/models/presentation-project.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormAssignmentModel } from "@domains/formAssignments/models/formAssignment.model";
import { FormModel } from "@domains/forms/models/form.model";
import { getFormVideoPlayback } from "@domains/forms/services/formVideoPlayback.service";
import { sendExternalEvaluationCopy } from "./externalEvaluatorMail.service";
import { getRateLimiter } from "@resources/rateLimiter/rateLimiter.config";
import { hashOpaqueToken } from "@utils/helpers/token/opaqueToken.helper";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { ConflictError, ForbiddenError, NotFoundError, TooManyRequestsError } from "@utils/errors";
import { UserModel } from "@domains/users/models/user.model";
import type { IEvaluationAnswer } from "@app-types/models/evaluation.model.types";

/**
 * API pública do avaliador externo (magic link, X3). Sem login: o token é a credencial. Em TODA requisição: token
 * válido (hash), convite ativo e não vencido, contexto em andamento, alvo liberado pelo convite e sem conflito.
 * Token inválido/revogado/vencido = 404 genérico (não revela se existiu) e consome 1 tentativa do IP.
 *
 * Identidade (PLANO_CONVITE_AVALIACAO_V2, Parte B): o token AUTORIZA; quem avalia é decidido no acesso. Se o e-mail do
 * convite tem conta, exige login com ESSA conta e a avaliação é gravada nela (`evaluatorId` + `invite`); sem conta,
 * segue anônima (`external`). Nunca identifica só pelo e-mail — sem login, quem tivesse o link avaliaria "como" a conta.
 */

const INVALID_LINK = "Link de avaliação inválido ou expirado.";
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const FAILURE_LIMIT = 10;

type InviteDoc = InstanceType<typeof ExternalEvaluatorInviteModel>;

const failureKey = (ip: string) => `ip:${ip || "unknown"}`;

const rejectToken = async (ip: string): Promise<never> => {
    await getRateLimiter("externalInviteTokenFailure").consume(failureKey(ip)).catch(() => undefined);
    throw new NotFoundError(INVALID_LINK);
};

/** Convite do token, já com o freio de tentativas inválidas por IP. Falha do Redis não derruba (só perde o freio). */
const loadActiveInvite = async (token: string, ip: string): Promise<InviteDoc> => {
    const attempts = await getRateLimiter("externalInviteTokenFailure").get(failureKey(ip)).catch(() => null);
    if (attempts && attempts.consumedPoints >= FAILURE_LIMIT) {
        throw new TooManyRequestsError("Muitas tentativas com links inválidos. Tente novamente mais tarde.");
    }
    if (!TOKEN_PATTERN.test(token)) return rejectToken(ip);

    const invite = await ExternalEvaluatorInviteModel.findOne({ tokenHash: hashOpaqueToken(token) }).exec();
    if (!invite || deriveInviteStatus(invite) !== "active") return rejectToken(ip);
    return invite;
};

/** Quem está avaliando por este link. */
type Identity =
    | { mode: "anonymous" }
    | { mode: "account"; status: "ok"; userId: Types.ObjectId; uid: string; name: string; maskedEmail: string }
    | { mode: "account"; status: "login_required" | "wrong_account"; maskedEmail: string };
type AccountIdentity = Extract<Identity, { status: "ok" }>;

const maskEmail = (email: string) => {
    const [local = "", domain = ""] = email.split("@");
    return `${local.slice(0, 1)}***@${domain}`;
};

const resolveIdentity = async (invite: InviteDoc, requesterUid: string | null): Promise<Identity> => {
    // E-mail do User não é normalizado no cadastro: compara sem caixa (o do convite já é minúsculo).
    const account = (await UserModel.findOne({ email: invite.email })
        .collation({ locale: "en", strength: 2 })
        .select("_id uid name")
        .lean()
        .exec()) as { _id: Types.ObjectId; uid: string; name: string } | null;
    if (!account) return { mode: "anonymous" };
    const maskedEmail = maskEmail(invite.email);
    if (!requesterUid) return { mode: "account", status: "login_required", maskedEmail };
    if (account.uid !== requesterUid) return { mode: "account", status: "wrong_account", maskedEmail };
    return { mode: "account", status: "ok", userId: account._id, uid: account.uid, name: account.name, maskedEmail };
};

const isAccount = (identity: Identity): identity is AccountIdentity => identity.mode === "account" && identity.status === "ok";

/** O que o front recebe da identidade (sem ids internos). */
const toIdentityView = (identity: Identity) =>
    identity.mode === "anonymous"
        ? { mode: "anonymous" as const }
        : { mode: "account" as const, status: identity.status, maskedEmail: identity.maskedEmail };

/** Login exigido / conta errada: 403 com código próprio (401 dispararia o sign-out global do front). */
const assertIdentity = (identity: Identity) => {
    if (identity.mode === "anonymous" || identity.status === "ok") return;
    throw identity.status === "login_required"
        ? new ForbiddenError(
              `Este convite é para ${identity.maskedEmail}, que tem conta no Santa Avalia — entre com ela para avaliar.`,
              "EXTERNAL_LOGIN_REQUIRED",
          )
        : new ForbiddenError(`Este convite é para ${identity.maskedEmail} — entre com essa conta para avaliar.`, "EXTERNAL_WRONG_ACCOUNT");
};

interface PublicContext {
    type: "event" | "presentation";
    id: string;
    name: string;
    /** Cabeçalho das páginas públicas: avatar, resumo e fim previsto (contagem regressiva). */
    imageUrl: string | null;
    shortDescription: string | null;
    endsAt: string | null;
    /** Estado "fechado" com mensagem amigável — o link é válido, mas agora não dá para avaliar. */
    blocked: { code: string; message: string } | null;
    /** Guarda de evento para `resolveEvaluationEditBlock` (null na apresentação: o bloqueio já está em `blocked`). */
    eventGuard: { status?: string | null; isArchived?: boolean | null; isMember: boolean } | null;
    /** Apresentação: estado do modo "um projeto por vez" (null no evento). */
    turn: PresentationTurnState | null;
    pairs: InviteTargetPair[];
}

const toIso = (date: Date | string | null | undefined) => (date ? new Date(date).toISOString() : null);

/** Parte do contexto que as páginas públicas mostram no cabeçalho. */
const toContextView = (ctx: PublicContext) => ({
    type: ctx.type,
    id: ctx.id,
    name: ctx.name,
    imageUrl: ctx.imageUrl,
    shortDescription: ctx.shortDescription,
    endsAt: ctx.endsAt,
    blocked: ctx.blocked,
});

const loadPublicContext = async (invite: InviteDoc): Promise<PublicContext> => {
    if (invite.contextType === "event") {
        const event = (await AcademicEventModel.findById(invite.eventId).select("name status isArchived isDeleted shortDescription image effectiveEndAt extendedEndAt").lean().exec()) as {
            _id: unknown;
            name: string;
            status?: string | null;
            isArchived?: boolean;
            isDeleted?: boolean;
            shortDescription?: string | null;
            image?: { url?: string | null } | null;
            effectiveEndAt?: Date | null;
            extendedEndAt?: Date | null;
        } | null;
        if (!event || event.isDeleted) throw new NotFoundError(INVALID_LINK);
        const blocked =
            event.status === "draft" || event.status === "upcoming"
                ? { code: "EXTERNAL_CONTEXT_NOT_STARTED", message: "O evento ainda não começou — as avaliações abrem quando ele for iniciado." }
                : event.status !== "in_progress" || event.isArchived
                  ? { code: "EXTERNAL_CONTEXT_CLOSED", message: "O evento foi encerrado — não é mais possível avaliar por este link." }
                  : null;
        return {
            type: "event",
            id: String(event._id),
            name: event.name,
            imageUrl: event.image?.url ?? null,
            shortDescription: event.shortDescription || null,
            endsAt: toIso(event.extendedEndAt ?? event.effectiveEndAt),
            blocked,
            eventGuard: { status: event.status, isArchived: event.isArchived, isMember: true },
            turn: null,
            pairs: blocked ? [] : await loadEventInvitePairs(String(event._id)),
        };
    }

    const presentation = (await PresentationModel.findById(invite.presentationId).select("name status isDeleted description image period settings.evaluation currentProjectId presentedProjectIds").lean().exec()) as PresentationTurnState & {
        _id: unknown;
        name: string;
        status?: string;
        isDeleted?: boolean;
        description?: string | null;
        image?: { url?: string | null } | null;
        period?: { endDate?: Date | null } | null;
    } | null;
    if (!presentation || presentation.isDeleted) throw new NotFoundError(INVALID_LINK);
    const blocked =
        presentation.status === "draft"
            ? { code: "EXTERNAL_CONTEXT_NOT_STARTED", message: "A apresentação ainda não começou — as avaliações abrem quando ela for iniciada." }
            : presentation.status !== "in_progress"
              ? { code: "EXTERNAL_CONTEXT_CLOSED", message: "A apresentação foi encerrada — não é mais possível avaliar por este link." }
              : null;
    return {
        type: "presentation",
        id: String(presentation._id),
        name: presentation.name,
        imageUrl: presentation.image?.url ?? null,
        shortDescription: presentation.description || null,
        endsAt: toIso(presentation.period?.endDate),
        blocked,
        eventGuard: null,
        turn: presentation,
        pairs: blocked ? [] : await loadPresentationInvitePairs(String(presentation._id)),
    };
};

const assertOpen = (ctx: PublicContext) => {
    if (ctx.blocked) throw new ConflictError(ctx.blocked.message, ctx.blocked.code);
};

/** Convite + identidade aceita + contexto aberto + alvo liberado. */
const loadTarget = async (token: string, ip: string, projectId: string, formId: string, requesterUid: string | null) => {
    const invite = await loadActiveInvite(token, ip);
    const identity = await resolveIdentity(invite, requesterUid);
    assertIdentity(identity);
    const ctx = await loadPublicContext(invite);
    assertOpen(ctx);
    const pair = resolveInviteTargets(invite, ctx.pairs).find((item) => pairKey(item.projectId, item.formId) === pairKey(projectId, formId));
    if (!pair) throw new NotFoundError("Este projeto não está liberado para você avaliar.");
    return { invite, identity, ctx, pair };
};

const contextFilter = (ctx: PublicContext) =>
    ctx.type === "event" ? { eventId: new Types.ObjectId(ctx.id) } : { presentationId: new Types.ObjectId(ctx.id) };

const pairFilter = (ctx: PublicContext, pair: InviteTargetPair) => ({
    ...contextFilter(ctx),
    projectId: new Types.ObjectId(pair.projectId),
    formId: new Types.ObjectId(pair.formId),
});

/**
 * Avaliação deste link para o par. Com conta: a da conta (por convite OU a designada de sempre) e, se não houver, a
 * anônima deste convite feita antes de a conta existir (vira da conta no próximo salvamento — B-Q3).
 */
const findExternalEvaluation = async (invite: InviteDoc, ctx: PublicContext, pair: InviteTargetPair, identity: Identity) => {
    if (isAccount(identity)) {
        const own = await EvaluationModel.findOne({ ...pairFilter(ctx, pair), evaluatorId: identity.userId }).exec();
        if (own) return own;
    }
    return EvaluationModel.findOne({ ...pairFilter(ctx, pair), "external.inviteId": invite._id }).exec();
};

/**
 * A avaliação DESIGNADA da conta (não nasceu do convite) segue pela tela normal do app: o form do link não tem as
 * perguntas de upload, e salvar por aqui apagaria os anexos que a pessoa já enviou.
 */
const isRegularEvaluation = (evaluation: { evaluatorId?: unknown; invite?: { inviteId?: unknown } | null } | null) =>
    !!evaluation?.evaluatorId && !evaluation.invite?.inviteId;

const assertNotRegular = (evaluation: EvaluationDoc | null) => {
    if (evaluation && isRegularEvaluation(evaluation)) {
        throw new ConflictError("Você já avalia este projeto pelo evento — continue pela sua área de avaliações.", "EXTERNAL_USE_APP", {
            evaluationId: String(evaluation._id),
        });
    }
};

/**
 * A avaliação do externo só nasce no 1º salvamento/envio (abrir o link não cria nada): ela não conta como "esperada"
 * nem aparece como pendente/atrasada. Vínculo: evento = o FormAssignment do par; apresentação = o id sintético do par
 * (o mesmo dos membros, se já existir).
 */
const ensureExternalEvaluation = async (
    invite: InviteDoc,
    ctx: PublicContext,
    pair: InviteTargetPair,
    identity: Identity,
): Promise<EvaluationDoc> => {
    const existing = await findExternalEvaluation(invite, ctx, pair, identity);
    assertNotRegular(existing);
    if (existing) {
        // Anônima deste convite + agora logado na conta do e-mail convidado: passa a ser da conta (mesmas respostas).
        // Não colide com o índice (vínculo, avaliador): `findExternalEvaluation` já viu que a conta não tem outra no par.
        if (isAccount(identity) && !existing.evaluatorId) {
            existing.evaluatorId = identity.userId;
            existing.external = null;
            existing.invite = { inviteId: invite._id as Types.ObjectId, name: identity.name };
            await existing.save();
        }
        return existing;
    }

    let formAssignmentId: Types.ObjectId | null = null;
    if (ctx.type === "event") {
        const assignment = await FormAssignmentModel.findOne({ eventId: ctx.id, projectId: pair.projectId, formId: pair.formId })
            .select("_id")
            .lean()
            .exec();
        if (!assignment) throw new NotFoundError("Este projeto não está liberado para você avaliar.");
        formAssignmentId = assignment._id as Types.ObjectId;
    } else {
        const sibling = await EvaluationModel.findOne({ presentationId: ctx.id, projectId: pair.projectId, formId: pair.formId })
            .select("formAssignmentId")
            .lean()
            .exec();
        formAssignmentId = (sibling?.formAssignmentId as Types.ObjectId | undefined) ?? new Types.ObjectId();
    }

    try {
        const [payload] = await withFormRevisionPause([{
            contextType: ctx.type,
            eventId: ctx.type === "event" ? ctx.id : null,
            presentationId: ctx.type === "presentation" ? ctx.id : null,
            formId: pair.formId,
            projectId: pair.projectId,
            formAssignmentId,
            ...(isAccount(identity)
                ? { evaluatorId: identity.userId, external: null, invite: { inviteId: invite._id, name: identity.name } }
                : { evaluatorId: null, external: { inviteId: invite._id, name: invite.name, email: invite.email } }),
            answers: [],
            status: "available" as const,
        }]);
        return await EvaluationModel.create(payload);
    } catch (err) {
        // Duas abas salvando ao mesmo tempo: o índice único (vínculo, convite) barra a 2ª — usa a que ganhou.
        if ((err as { code?: number }).code === 11000) {
            const winner = await findExternalEvaluation(invite, ctx, pair, identity);
            if (winner) return winner;
        }
        throw err;
    }
};

type ProjectCardRow = { _id: unknown; name?: string; description?: string | null; image?: { url?: string | null } | null };

/** Projeto do evento (Project) ou da apresentação (PresentationProject) — só o que o cartão mostra. */
const findProjectCards = async (ctx: PublicContext, projectIds: string[]): Promise<ProjectCardRow[]> => {
    const filter = { _id: { $in: projectIds } };
    const fields = "name description image";
    return (
        ctx.type === "event"
            ? await ProjectModel.find(filter).select(fields).lean().exec()
            : await PresentationProjectModel.find(filter).select(fields).lean().exec()
    ) as ProjectCardRow[];
};

const loadProjectCard = async (ctx: PublicContext, projectId: string) => {
    const [project] = await findProjectCards(ctx, [projectId]);
    return {
        id: projectId,
        name: project?.name ?? "",
        description: project?.description ?? null,
        imageUrl: project?.image?.url ?? null,
    };
};

/** O que o externo vê da própria avaliação (sem campos internos de gestão). */
const toPublicEvaluationView = (evaluation: Record<string, any>) => ({
    id: String(evaluation._id ?? evaluation.id),
    status: evaluation.status,
    answers: evaluation.answers ?? [],
    generalFeedback: evaluation.generalFeedback ?? "",
    formRevision: evaluation.formRevision ?? null,
    finalGrade: evaluation.finalGrade ?? null,
    finalPercentage: evaluation.finalPercentage ?? null,
    submittedAt: evaluation.submittedAt ? new Date(evaluation.submittedAt).toISOString() : null,
    reopenReason: evaluation.reopenReason ?? null,
});

const editState = (ctx: PublicContext, evaluation: EvaluationDoc | null, projectId: string) => {
    if (ctx.blocked) return { allowed: false, code: ctx.blocked.code, message: ctx.blocked.message };
    const turnBlock = ctx.turn ? getPresentationTurnBlock(ctx.turn, projectId) : null;
    if (turnBlock) return { allowed: false, code: turnBlock.code, message: turnBlock.message };
    if (!evaluation) return { allowed: true, code: null, message: null };
    const block = resolveEvaluationEditBlock({ event: ctx.eventGuard, evaluation, session: null });
    return { allowed: block === null, code: block?.code ?? null, message: block?.message ?? null };
};

/** GET /:token — quem é, onde, e a lista de projetos×forms com o estado de cada um. Conta o acesso. */
export const getExternalInviteOverviewService = async (token: string, ip: string, requesterUid: string | null) => {
    const invite = await loadActiveInvite(token, ip);
    const [ctx, identity] = await Promise.all([loadPublicContext(invite), resolveIdentity(invite, requesterUid)]);
    await ExternalEvaluatorInviteModel.updateOne({ _id: invite._id }, { $inc: { accessCount: 1 }, $set: { lastAccessAt: new Date() } });

    // Login exigido / conta errada: diz só para quem é o convite (e-mail mascarado), sem a lista de projetos.
    if (identity.mode === "account" && identity.status !== "ok") {
        return {
            evaluator: { name: invite.name },
            identity: toIdentityView(identity),
            context: toContextView(ctx),
            targets: [],
        };
    }

    const targets = resolveInviteTargets(invite, ctx.pairs);
    const ownFilter = isAccount(identity)
        ? { $or: [{ "external.inviteId": invite._id }, { evaluatorId: identity.userId }] }
        : { "external.inviteId": invite._id };
    const [evaluations, forms, projects] = await Promise.all([
        EvaluationModel.find({ ...contextFilter(ctx), ...ownFilter })
            .select("projectId formId status submittedAt evaluatorId invite")
            .lean()
            .exec(),
        FormModel.find({ _id: { $in: [...new Set(targets.map((t) => t.formId))] } }).select("title").lean().exec(),
        findProjectCards(ctx, [...new Set(targets.map((t) => t.projectId))]),
    ]);
    // A da conta vence a anônima antiga do mesmo par (a anônima vira da conta no próximo salvamento).
    const evaluationByPair = new Map<string, (typeof evaluations)[number]>();
    for (const row of evaluations) {
        const key = pairKey(row.projectId, row.formId);
        if (!evaluationByPair.has(key) || row.evaluatorId) evaluationByPair.set(key, row);
    }
    const formTitle = new Map(forms.map((form) => [String(form._id), (form as { title?: string }).title ?? "Formulário"]));
    const imageByProject = new Map(
        projects.map((project) => [String(project._id), (project as { image?: { url?: string | null } | null }).image?.url ?? null]),
    );

    return {
        evaluator: { name: isAccount(identity) ? identity.name : invite.name },
        identity: toIdentityView(identity),
        context: toContextView(ctx),
        targets: targets.map((pair) => {
            const evaluation = evaluationByPair.get(pairKey(pair.projectId, pair.formId));
            const state = !evaluation ? "pending" : evaluation.status === "completed" ? "completed" : "in_progress";
            return {
                projectId: pair.projectId,
                projectName: pair.projectName,
                projectImageUrl: imageByProject.get(pair.projectId) ?? null,
                formId: pair.formId,
                formTitle: formTitle.get(pair.formId) ?? "Formulário",
                state,
                // Apresentação "um projeto por vez": ainda não é a vez deste projeto.
                released: ctx.turn ? isPresentationProjectReleased(ctx.turn, pair.projectId) : true,
                // Avaliação designada da conta: abre pela tela normal do app (ver `isRegularEvaluation`).
                appEvaluationId: evaluation && isRegularEvaluation(evaluation) ? String(evaluation._id) : null,
                submittedAt: evaluation?.submittedAt ? new Date(evaluation.submittedAt).toISOString() : null,
            };
        }),
    };
};

/** GET /:token/targets/:projectId/:formId — o form (sem perguntas de upload), o projeto e o rascunho, se houver. */
export const getExternalTargetService = async (token: string, ip: string, projectId: string, formId: string, requesterUid: string | null) => {
    const { invite, identity, ctx, pair } = await loadTarget(token, ip, projectId, formId, requesterUid);
    const [form, evaluation, project] = await Promise.all([
        FormModel.findById(pair.formId).lean().exec(),
        findExternalEvaluation(invite, ctx, pair, identity),
        loadProjectCard(ctx, pair.projectId),
    ]);
    if (!form) throw new NotFoundError("Formulário não encontrado.");
    assertNotRegular(evaluation);

    return {
        evaluator: { name: isAccount(identity) ? identity.name : invite.name, email: invite.email },
        identity: toIdentityView(identity),
        context: toContextView(ctx),
        project,
        form: buildEvaluationFormView(
            withFormSnapshotUrl(formatEntityId(withoutFileUploadQuestions(form), { removeV: true, dateToIso: true, deep: true })) as Record<string, any>,
        ),
        evaluation: evaluation ? toPublicEvaluationView(evaluation.toObject()) : null,
        edit: editState(ctx, evaluation, String(pair.projectId)),
    };
};

type SaveInput = { answers?: IEvaluationAnswer[]; generalFeedback?: string; formRevision?: number };
type SubmitInput = { answers: IEvaluationAnswer[]; generalFeedback?: string; finalGrade?: number; formRevision?: number };

/** Externo nunca envia resposta de `file_upload` (o form dele não tem a pergunta). */
const dropFileAnswers = <T extends { answers?: IEvaluationAnswer[] }>(input: T): T =>
    input.answers ? { ...input, answers: input.answers.filter((answer) => answer.questionType !== "file_upload") } : input;

/** PATCH /:token/targets/:projectId/:formId — autosave (cria a avaliação no 1º salvamento). */
/** Com conta: notifica/registra como o User; anônimo: pelo nome do convite. */
const actorOf = (invite: InviteDoc, identity: Identity) => (isAccount(identity) ? { uid: identity.uid } : { externalName: invite.name });

export const saveExternalDraftService = async (
    token: string,
    ip: string,
    projectId: string,
    formId: string,
    input: SaveInput,
    requesterUid: string | null,
) => {
    const { invite, identity, ctx, pair } = await loadTarget(token, ip, projectId, formId, requesterUid);
    const evaluation = await ensureExternalEvaluation(invite, ctx, pair, identity);
    const { startedLate } = await assertEvaluationEditable(evaluation, { external: true });
    const saved = await saveEvaluationAnswers(evaluation, { startedLate, actor: actorOf(invite, identity) }, dropFileAnswers(input));
    return toPublicEvaluationView(saved as unknown as Record<string, any>);
};

/** PATCH /:token/targets/:projectId/:formId/submit — mesmo motor de validação e nota do membro. */
export const submitExternalEvaluationService = async (
    token: string,
    ip: string,
    projectId: string,
    formId: string,
    input: SubmitInput,
    requesterUid: string | null,
) => {
    const { invite, identity, ctx, pair } = await loadTarget(token, ip, projectId, formId, requesterUid);
    const evaluation = await ensureExternalEvaluation(invite, ctx, pair, identity);
    const { startedLate } = await assertEvaluationEditable(evaluation, { external: true });
    const submitted = await submitEvaluationAnswers(evaluation, { startedLate, actor: actorOf(invite, identity) }, dropFileAnswers(input));
    // Cópia por e-mail só para o anônimo (quem tem conta vê a avaliação em "Minhas avaliações").
    if (!isAccount(identity)) void sendExternalEvaluationCopy(String(evaluation._id));
    return {
        evaluator: { name: isAccount(identity) ? identity.name : invite.name, email: invite.email },
        evaluation: toPublicEvaluationView(submitted as unknown as Record<string, any>),
    };
};

/** GET /:token/targets/:projectId/:formId/form-videos/:videoFile/url — vídeo da questão (URL assinada curta). */
export const getExternalFormVideoUrlService = async (
    token: string,
    ip: string,
    projectId: string,
    formId: string,
    videoFile: string,
    requesterUid: string | null,
) => {
    const { pair } = await loadTarget(token, ip, projectId, formId, requesterUid);
    const form = await FormModel.findById(pair.formId).select("sections").lean().exec();
    return getFormVideoPlayback(form?.sections, videoFile);
};
