import { Types } from "mongoose";
import { ExternalEvaluatorInviteModel } from "../models/externalEvaluatorInvite.model";
import { CreateExternalInviteInput } from "../dtos/externalInvite.dto";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { FormAssignmentModel } from "@domains/formAssignments/models/formAssignment.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormModel } from "@domains/forms/models/form.model";
import { UserModel } from "@domains/users/models/user.model";
import { PresentationProjectRepository } from "@domains/presentations/repositories/presentation-project.repository";
import { loadPresentationForActor } from "@domains/presentations/helpers/presentationAccess.helper";
import { GroupMemberLike, isEmailInGroup } from "@domains/evaluations/utils/evaluatorConflict.helper";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import { generateOpaqueToken } from "@utils/helpers/token/opaqueToken.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { BadRequestError, NotFoundError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { IExternalEvaluatorInvite } from "@app-types/models/externalEvaluatorInvite.model.types";

/** Convites ativos (não revogados nem vencidos) por evento/apresentação — freio contra abuso. */
export const MAX_ACTIVE_INVITES_PER_CONTEXT = 50;

/** Evento: as rotas já passaram por loadEvent + canManageEvaluations. Apresentação: o acesso é checado aqui. */
export type InviteContextRef =
    | { kind: "event"; event: Pick<AcademicEvent, "id" | "name" | "status"> }
    | { kind: "presentation"; presentationId: string };

export interface InviteTargetPair {
    projectId: string;
    projectName: string;
    formId: string;
    groupMembers: GroupMemberLike[];
}

export interface ResolvedInviteContext {
    contextType: "event" | "presentation";
    contextId: Types.ObjectId;
    contextName: string;
    /** Encerrado/concluído/cancelado — não aceita convite novo nem regenerar. */
    isFinished: boolean;
    pairs: InviteTargetPair[];
}

export const pairKey = (projectId: unknown, formId: unknown) => `${String(projectId)}:${String(formId)}`;

export const inviteContextFilter = (ctx: Pick<ResolvedInviteContext, "contextType" | "contextId">) =>
    ctx.contextType === "event" ? { eventId: ctx.contextId } : { presentationId: ctx.contextId };

/** Pares avaliáveis do evento: vínculos form×projeto de projetos publicados. */
export const loadEventInvitePairs = async (eventId: string): Promise<InviteTargetPair[]> => {
    const assignments = await FormAssignmentModel.find({ eventId }).select("projectId formId").lean().exec();
    const projects = await ProjectModel.find({
        _id: { $in: assignments.map((row) => row.projectId) },
        isPublished: true,
        isDeleted: { $ne: true },
    })
        .select("name groupMembers")
        .lean()
        .exec();
    const projectById = new Map(projects.map((project) => [String(project._id), project]));
    return assignments.flatMap((row) => {
        const project = projectById.get(String(row.projectId));
        if (!project) return [];
        return [{
            projectId: String(row.projectId),
            projectName: project.name,
            formId: String(row.formId),
            groupMembers: (project.groupMembers ?? []) as GroupMemberLike[],
        }];
    });
};

/** Pares avaliáveis da apresentação: cada form de cada projeto. */
export const loadPresentationInvitePairs = async (presentationId: string): Promise<InviteTargetPair[]> => {
    const projects = await PresentationProjectRepository.findAllByPresentation(presentationId);
    return projects.flatMap((project) =>
        (project.formIds ?? []).map((formId) => ({
            projectId: String(project._id),
            projectName: project.name,
            formId: String(formId),
            groupMembers: (project.groupMembers ?? []) as GroupMemberLike[],
        })),
    );
};

export const resolveInviteContext = async (ref: InviteContextRef, uid: string): Promise<ResolvedInviteContext> => {
    if (ref.kind === "event") {
        const { event } = ref;
        return {
            contextType: "event",
            contextId: new Types.ObjectId(event.id),
            contextName: event.name,
            isFinished: isEventFinished(event.status) || event.status === "cancelled",
            pairs: await loadEventInvitePairs(event.id),
        };
    }

    const { doc } = await loadPresentationForActor(uid, ref.presentationId, "manage");
    return {
        contextType: "presentation",
        contextId: new Types.ObjectId(String(doc._id)),
        contextName: doc.name,
        isFinished: doc.status === "finished",
        pairs: await loadPresentationInvitePairs(ref.presentationId),
    };
};

/**
 * Pares que o convite libera AGORA: os escolhidos (ou todos) que ainda existem no contexto, sem os projetos em que o
 * e-mail do convidado integra o grupo (conflito refiltrado a cada acesso — o grupo pode mudar depois do convite).
 */
export const resolveInviteTargets = (
    invite: Pick<IExternalEvaluatorInvite, "email" | "targets">,
    pairs: InviteTargetPair[],
): InviteTargetPair[] => {
    const chosen = new Set((invite.targets ?? []).map((target) => pairKey(target.projectId, target.formId)));
    return pairs.filter(
        (pair) => (chosen.size === 0 || chosen.has(pairKey(pair.projectId, pair.formId))) && !isEmailInGroup(invite.email, pair.groupMembers),
    );
};

/** Status visível: `expired` é derivado da validade (nunca gravado). */
export const deriveInviteStatus = (invite: Pick<IExternalEvaluatorInvite, "status" | "expiresAt">, now = new Date()) => {
    if (invite.status === "revoked") return "revoked" as const;
    if (invite.expiresAt && invite.expiresAt.getTime() <= now.getTime()) return "expired" as const;
    return "active" as const;
};

const activeInviteFilter = (now: Date) => ({
    status: "active",
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
});

const buildEvaluateUrl = (token: string) => `${(process.env.FRONTEND_BASE_URL ?? "").replace(/\/+$/, "")}/avaliar/${token}`;

type FormSectionsLike = { name?: string; sections?: { content?: { type?: string; questionType?: string }[] }[] };

/** Forms com pergunta de upload — o externo não envia arquivo (a pergunta vira "não se aplica"); o organizador é avisado. */
const findFormsWithUpload = async (formIds: string[]) => {
    const forms = (await FormModel.find({ _id: { $in: formIds } }).select("name sections").lean().exec()) as (FormSectionsLike & {
        _id: unknown;
    })[];
    return forms
        .filter((form) =>
            (form.sections ?? []).some((section) =>
                (section.content ?? []).some((item) => item.type === "question" && item.questionType === "file_upload"),
            ),
        )
        .map((form) => ({ id: String(form._id), name: form.name ?? "Formulário" }));
};

const sendInviteEmail = async (opts: { name: string; email: string; contextName: string; uid: string; token: string }) => {
    const inviter = (await UserModel.findOne({ uid: opts.uid }).select("name").lean().exec()) as { name?: string } | null;
    addTransactionalEmailJob({
        type: "external-evaluator-invite",
        payload: {
            name: opts.name,
            email: opts.email,
            contextName: opts.contextName,
            invitedByName: inviter?.name ?? "A organização",
            evaluateUrl: buildEvaluateUrl(opts.token),
        },
    }).catch(() => {});
};

type InviteRow = IExternalEvaluatorInvite & { _id: unknown };

const toInviteView = (invite: InviteRow, completedCount: number) => ({
    id: String(invite._id),
    name: invite.name,
    email: invite.email,
    status: deriveInviteStatus(invite),
    expiresAt: invite.expiresAt ? invite.expiresAt.toISOString() : null,
    /** Sem seleção = todos os vínculos do contexto (inclusive os criados depois). */
    allTargets: (invite.targets ?? []).length === 0,
    targets: (invite.targets ?? []).map((target) => ({ projectId: String(target.projectId), formId: String(target.formId) })),
    accessCount: invite.accessCount ?? 0,
    lastAccessAt: invite.lastAccessAt ? invite.lastAccessAt.toISOString() : null,
    completedCount,
    createdAt: invite.createdAt ? invite.createdAt.toISOString() : null,
    revokedAt: invite.revokedAt ? invite.revokedAt.toISOString() : null,
});

export type ExternalInviteView = ReturnType<typeof toInviteView>;

export const createExternalInviteService = async (ref: InviteContextRef, uid: string, input: CreateExternalInviteInput) => {
    const ctx = await resolveInviteContext(ref, uid);
    if (ctx.isFinished) throw new BadRequestError("Não é possível convidar avaliadores externos depois do encerramento.");
    if (ctx.pairs.length === 0) throw new BadRequestError("Ainda não há projetos com formulário vinculado para avaliar.");

    const now = new Date();
    const scope = inviteContextFilter(ctx);
    const [activeCount, duplicate] = await Promise.all([
        ExternalEvaluatorInviteModel.countDocuments({ ...scope, ...activeInviteFilter(now) }),
        ExternalEvaluatorInviteModel.exists({ ...scope, email: input.email, ...activeInviteFilter(now) }),
    ]);
    if (duplicate) throw new BadRequestError("Já existe um convite ativo para este e-mail. Use \"regenerar link\" para reenviar.");
    if (activeCount >= MAX_ACTIVE_INVITES_PER_CONTEXT) {
        throw new BadRequestError(`Limite de ${MAX_ACTIVE_INVITES_PER_CONTEXT} convites ativos atingido. Revogue algum antes de convidar.`);
    }

    // Alvos precisam existir no contexto; projeto em que o e-mail integra o grupo (conflito) sai e é avisado.
    const pairByKey = new Map(ctx.pairs.map((pair) => [pairKey(pair.projectId, pair.formId), pair]));
    const requested = input.targets.map((target) => {
        const pair = pairByKey.get(pairKey(target.projectId, target.formId));
        if (!pair) throw new BadRequestError("Há projeto/formulário selecionado que não pertence a este contexto.");
        return pair;
    });
    const scopePairs = requested.length > 0 ? requested : ctx.pairs;
    const conflicted = scopePairs.filter((pair) => isEmailInGroup(input.email, pair.groupMembers));
    const allowed = scopePairs.filter((pair) => !conflicted.includes(pair));
    if (allowed.length === 0) throw new BadRequestError("Esta pessoa integra todos os projetos selecionados (conflito de interesse).");

    const [inviterId, existingAccount, formsWithUpload] = await Promise.all([
        resolveUserObjectId(uid),
        UserModel.exists({ email: input.email }),
        findFormsWithUpload([...new Set(allowed.map((pair) => pair.formId))]),
    ]);
    if (!inviterId) throw new NotFoundError("Usuário não encontrado.");

    const { token, tokenHash } = generateOpaqueToken();
    const invite = await ExternalEvaluatorInviteModel.create({
        contextType: ctx.contextType,
        eventId: ctx.contextType === "event" ? ctx.contextId : null,
        presentationId: ctx.contextType === "presentation" ? ctx.contextId : null,
        name: input.name,
        email: input.email,
        tokenHash,
        expiresAt: input.expiresAt ?? null,
        // Seleção explícita guarda os pares já sem conflito; "todos" guarda vazio — vínculos novos entram sozinhos e o
        // conflito é refiltrado a cada acesso (X3).
        targets: requested.length > 0 ? allowed.map((pair) => ({ projectId: pair.projectId, formId: pair.formId })) : [],
        invitedById: inviterId,
    });

    await sendInviteEmail({ name: input.name, email: input.email, contextName: ctx.contextName, uid, token });

    return {
        invite: toInviteView(invite.toObject() as InviteRow, 0),
        /** Token em claro: só aqui e no regenerar (e no e-mail). */
        link: buildEvaluateUrl(token),
        warnings: {
            existingAccount: !!existingAccount,
            conflictedProjects: [...new Set(conflicted.map((pair) => pair.projectName))],
            formsWithUpload,
        },
    };
};

/** Projetos × formulários que podem entrar num convite (o seletor da tela de convidar), agrupados por projeto. */
export const listExternalInviteTargetsService = async (ref: InviteContextRef, uid: string) => {
    const ctx = await resolveInviteContext(ref, uid);
    const forms = (await FormModel.find({ _id: { $in: [...new Set(ctx.pairs.map((pair) => pair.formId))] } })
        .select("title")
        .lean()
        .exec()) as { _id: unknown; title?: string }[];
    const titleOf = new Map(forms.map((form) => [String(form._id), form.title ?? "Formulário"]));
    const byProject = new Map<string, { projectId: string; projectName: string; forms: { formId: string; formTitle: string }[] }>();
    for (const pair of ctx.pairs) {
        const project = byProject.get(pair.projectId) ?? { projectId: pair.projectId, projectName: pair.projectName, forms: [] };
        project.forms.push({ formId: pair.formId, formTitle: titleOf.get(pair.formId) ?? "Formulário" });
        byProject.set(pair.projectId, project);
    }
    return { isFinished: ctx.isFinished, projects: [...byProject.values()] };
};

export const listExternalInvitesService = async (ref: InviteContextRef, uid: string): Promise<ExternalInviteView[]> => {
    const ctx = await resolveInviteContext(ref, uid);
    const scope = inviteContextFilter(ctx);
    const invites = (await ExternalEvaluatorInviteModel.find(scope).sort({ createdAt: -1 }).lean().exec()) as InviteRow[];
    if (invites.length === 0) return [];

    const counts = await EvaluationModel.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { ...scope, "external.inviteId": { $in: invites.map((invite) => invite._id) }, status: "completed" } },
        { $group: { _id: "$external.inviteId", count: { $sum: 1 } } },
    ]);
    const completedByInvite = new Map(counts.map((row) => [String(row._id), row.count]));
    return invites.map((invite) => toInviteView(invite, completedByInvite.get(String(invite._id)) ?? 0));
};

const findInviteInContext = async (ctx: ResolvedInviteContext, inviteId: string) => {
    if (!Types.ObjectId.isValid(inviteId)) throw new BadRequestError("ID inválido.");
    const invite = await ExternalEvaluatorInviteModel.findOne({ _id: inviteId, ...inviteContextFilter(ctx) }).exec();
    if (!invite) throw new NotFoundError("Convite não encontrado.");
    return invite;
};

/** Revogar é definitivo e idempotente; o que o externo já enviou continua valendo. */
export const revokeExternalInviteService = async (ref: InviteContextRef, uid: string, inviteId: string) => {
    const ctx = await resolveInviteContext(ref, uid);
    const invite = await findInviteInContext(ctx, inviteId);
    if (invite.status !== "revoked") {
        invite.status = "revoked";
        invite.revokedAt = new Date();
        invite.revokedById = await resolveUserObjectId(uid);
        await invite.save();
    }
    return toInviteView(invite.toObject() as InviteRow, 0);
};

/** Novo token (o anterior para de funcionar) + reenvio do e-mail. Revogado/vencido não volta: crie outro convite. */
export const regenerateExternalInviteService = async (ref: InviteContextRef, uid: string, inviteId: string) => {
    const ctx = await resolveInviteContext(ref, uid);
    if (ctx.isFinished) throw new BadRequestError("O encerramento já invalidou os links de avaliação externa.");
    const invite = await findInviteInContext(ctx, inviteId);
    const status = deriveInviteStatus(invite);
    if (status === "revoked") throw new BadRequestError("Convite revogado não pode ser reativado — crie um novo.");
    if (status === "expired") throw new BadRequestError("Convite vencido — crie um novo com outra validade.");

    const { token, tokenHash } = generateOpaqueToken();
    invite.tokenHash = tokenHash;
    await invite.save();
    await sendInviteEmail({ name: invite.name, email: invite.email, contextName: ctx.contextName, uid, token });
    return { invite: toInviteView(invite.toObject() as InviteRow, 0), link: buildEvaluateUrl(token) };
};
