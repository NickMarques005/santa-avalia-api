import { Types } from "mongoose";
import { ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { EVALUATION_PENDING_STATUSES } from "@app-types/models/evaluation.model.types";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import type { IFormAssignedEvaluator } from "@app-types/models/formAssignment.model.types";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { EvaluationModel } from "../models/evaluation.model";
import { toEvaluationTimerView } from "../utils/evaluationTimer.helper";
import type { IEvaluationTimer } from "@app-types/models/evaluation.model.types";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { scheduleEventProgress } from "@domains/events/services/eventProgress.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { recordAllEvaluationsCompletedIfDone } from "./evaluationLiveActivity.service";
import { buildEvaluationPayloadsForAssignment, fmt, notifyEvaluationChange } from "./evaluation.service";
import { loadAvailabilityContext } from "./availabilityContext.service";
import { assertEvaluatorsNotInProjectGroup, loadConflictedPairs } from "./evaluatorConflict.service";
import { conflictKey } from "../utils/evaluatorConflict.helper";
import { getEvaluationEventBlock } from "../utils/evaluationEventGuard.helper";
import { deriveEvaluationStatus, evaluateAvailability } from "../utils/evaluationAvailability.helper";
import {
    OPEN_ASSIGNMENT_CLOSED_MESSAGE,
    countSlotsLeft,
    resolveClaimBlock,
    resolveOpenEvaluatorsLimit,
} from "../utils/openAssignmentClaim.helper";
import type {
    ClaimEvaluationResultDto,
    OpenAssignmentFormDto,
    OpenAssignmentProjectDto,
    OpenAssignmentsDto,
} from "../dtos/openAssignment.dto";

/**
 * Vínculo "Aberto": quem tem `canGrade` cria a PRÓPRIA avaliação de um vínculo form×projeto. A elegibilidade vive em
 * `openAssignmentClaim.helper` (pura); aqui ficam o carregamento, a vaga atômica e a criação idempotente.
 *
 * O claim também acrescenta o usuário a `gradedEvaluators` — live, alertas, "minhas avaliações", trava de remoção e
 * consolidação leem essa lista e passam a enxergar o avaliador sem mudança.
 */

type ClaimEvent = Pick<AcademicEvent, "id" | "status" | "isArchived" | "members" | "settings">;

const evaluatorsOf = (assignment: { gradedEvaluators?: { userId: unknown }[] | null }) => assignment.gradedEvaluators ?? [];

const isListed = (assignment: { gradedEvaluators?: { userId: unknown }[] | null }, userId: string): boolean =>
    evaluatorsOf(assignment).some((entry) => String(entry.userId) === userId);

export const claimEvaluationService = async (opts: {
    event: ClaimEvent;
    formAssignmentId: string;
    uid: string;
}): Promise<ClaimEvaluationResultDto> => {
    const { event, formAssignmentId, uid } = opts;
    const eventId = event.id;
    const member = event.members?.find((m) => m.uid === uid);
    if (!member) throw new ForbiddenError("Você não é membro deste evento.", "INSUFFICIENT_EVENT_PERMISSION");

    const assignment = await FormAssignmentRepository.findById(formAssignmentId);
    if (!assignment || String(assignment.eventId) !== eventId) {
        throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento.");
    }

    const existing = await EvaluationModel.findOne({ formAssignmentId, evaluatorId: member.id }).lean();
    if (existing) return { evaluation: fmt(existing), created: false };

    const [project, form] = await Promise.all([
        ProjectModel.findOne({ _id: assignment.projectId, eventId, isDeleted: false }).select("name isPublished groupMembers").lean(),
        FormModel.findOne({ _id: assignment.formId, isDeleted: false }).select("status").lean(),
    ]);
    if (!project || !form) throw new NotFoundError("Projeto ou formulário do vínculo não encontrado.");

    const listed = isListed(assignment, member.id);
    const block = resolveClaimBlock({
        canGrade: checkEventPermission(event as AcademicEvent, uid, "canGrade"),
        event,
        projectPublished: project.isPublished === true,
        formPublished: form.status === "published",
        accessMode: assignment.accessMode,
        alreadyListed: listed,
        evaluatorCount: evaluatorsOf(assignment).length,
        openEvaluatorsLimit: assignment.openEvaluatorsLimit,
        openClosed: !!assignment.openClosedAt,
    });
    if (block) {
        throw block.status === 403 ? new ForbiddenError(block.message, block.code) : new ConflictError(block.message, block.code);
    }

    await assertEvaluatorsNotInProjectGroup(project, [{ userId: member.id, name: member.name }]);

    const snapshot: IFormAssignedEvaluator = {
        userId: new Types.ObjectId(member.id),
        name: member.name,
        avatarUrl: member.avatar ?? null,
        role: member.isOrganizer ? "organizador" : member.role,
        scheduledAt: null,
        consolidationWeight: null,
    };

    let pushed = false;
    if (!listed) {
        const updated = await FormAssignmentRepository.pushEvaluatorIfRoom(
            formAssignmentId,
            snapshot,
            resolveOpenEvaluatorsLimit(assignment.openEvaluatorsLimit),
        );
        if (updated) {
            pushed = true;
        } else {
            // Perdeu a corrida: outro claim lotou o vínculo, ele deixou de ser aberto, ou o mesmo usuário já entrou.
            const fresh = await FormAssignmentRepository.findById(formAssignmentId);
            if (!fresh || !isListed(fresh, member.id)) {
                if (fresh?.accessMode === "open" && fresh.openClosedAt) {
                    throw new ConflictError(OPEN_ASSIGNMENT_CLOSED_MESSAGE, "OPEN_ASSIGNMENT_CLOSED");
                }
                throw fresh?.accessMode === "open"
                    ? new ConflictError(
                          `Este vínculo já tem o máximo de ${resolveOpenEvaluatorsLimit(fresh.openEvaluatorsLimit)} avaliadores.`,
                          "OPEN_ASSIGNMENT_FULL",
                      )
                    : new ConflictError("Este vínculo é restrito — só os avaliadores designados podem avaliá-lo.", "ASSIGNMENT_NOT_OPEN");
            }
        }
    }

    const sessionAssignment = await ProjectSessionAssignmentRepository.findByFormAssignmentId(formAssignmentId);
    const session = sessionAssignment ? await EventSessionRepository.findById(String(sessionAssignment.eventSessionId)) : null;
    const [payload] = buildEvaluationPayloadsForAssignment(
        eventId,
        {
            _id: assignment._id as Types.ObjectId,
            formId: assignment.formId as Types.ObjectId,
            projectId: assignment.projectId as Types.ObjectId,
            restrictedToSessionPeriod: assignment.restrictedToSessionPeriod ?? true,
            gradedEvaluators: [snapshot],
        },
        session ? { startsAt: session.startsAt, endsAt: session.endsAt } : null,
    );

    let created;
    try {
        created = await EvaluationsRepository.createEvaluation({ ...payload, createdBy: await resolveUserObjectId(uid) });
    } catch (err: any) {
        if (err?.code === 11000) {
            const duplicate = await EvaluationModel.findOne({ formAssignmentId, evaluatorId: member.id }).lean();
            if (duplicate) return { evaluation: fmt(duplicate), created: false };
        }
        // Sem avaliação não pode sobrar o avaliador na lista (apareceria no live como "sem iniciar" para sempre).
        if (pushed) await FormAssignmentRepository.pullEvaluator([formAssignmentId], member.id);
        throw err;
    }

    const evaluation = fmt(created);
    void notifyEvaluationChange({
        eventId,
        evaluationId: evaluation.id,
        projectId: String(assignment.projectId),
        formId: String(assignment.formId),
        actingUid: uid,
        kind: "evaluation-claimed",
        subType: "evaluation_claimed",
        data: evaluation,
    });
    return { evaluation, created: true };
};

type MineRow = {
    _id: unknown;
    lockedAt?: Date | null;
    lockReason?: OpenAssignmentFormDto["lockReason"];
    startedLate?: boolean | null;
    discarded?: boolean | null;
    timer?: IEvaluationTimer | null;
};

const toForm = (
    formAssignmentId: string,
    form: { _id: unknown; title?: string | null },
    state: OpenAssignmentFormDto["state"],
    slotsLeft: number | null,
    evaluation: MineRow | null | undefined,
    evaluationStatus: OpenAssignmentFormDto["evaluationStatus"],
    window: { startsAt: Date; endsAt: Date } | null | undefined,
): Omit<OpenAssignmentFormDto, "evaluatedBy"> => ({
    formAssignmentId,
    formId: String(form._id),
    formTitle: form.title ?? "",
    state,
    slotsLeft,
    evaluationId: evaluation ? String(evaluation._id) : null,
    evaluationStatus,
    lockedAt: evaluation?.lockedAt ? new Date(evaluation.lockedAt).toISOString() : null,
    lockReason: evaluation?.lockedAt ? (evaluation.lockReason ?? "manual") : null,
    startedLate: evaluation?.startedLate === true,
    discarded: evaluation?.discarded === true,
    timer: toEvaluationTimerView(evaluation?.timer),
    sessionStartsAt: window ? new Date(window.startsAt).toISOString() : null,
    sessionEndsAt: window ? new Date(window.endsAt).toISOString() : null,
});

const pushForm = (
    byProject: Map<string, OpenAssignmentProjectDto>,
    project: { name?: string | null; image?: { url?: string | null } | null },
    projectId: string,
    form: OpenAssignmentFormDto,
) => {
    const group = byProject.get(projectId) ?? {
        projectId,
        projectName: project.name ?? "",
        projectImageUrl: project.image?.url ?? null,
        forms: [],
    };
    group.forms.push(form);
    byProject.set(projectId, group);
};

/**
 * O que o usuário pode avaliar por conta própria: vínculos abertos de projetos publicados, sem conflito de
 * interesse, agrupados por projeto. Sem `canGrade` ou com o evento fora de andamento a lista é vazia.
 */
export const listOpenAssignmentsService = async (opts: { event: ClaimEvent; uid: string }): Promise<OpenAssignmentsDto> => {
    const { event, uid } = opts;
    const member = event.members?.find((m) => m.uid === uid);
    if (!member || !checkEventPermission(event as AcademicEvent, uid, "canGrade") || getEvaluationEventBlock(event)) {
        return { projects: [] };
    }

    const assignments = (await FormAssignmentRepository.findRawByEvent(event.id)).filter((a) => a.accessMode === "open");
    if (assignments.length === 0) return { projects: [] };

    const assignmentIds = assignments.map((a) => String(a._id));
    const [projects, forms, mine, availability, conflicts, completedByOthers] = await Promise.all([
        ProjectModel.find({ _id: { $in: [...new Set(assignments.map((a) => String(a.projectId)))] }, isPublished: true, isDeleted: false })
            .select("name image.url")
            .lean(),
        FormModel.find({ _id: { $in: [...new Set(assignments.map((a) => String(a.formId)))] }, status: "published", isDeleted: false })
            .select("title")
            .lean(),
        EvaluationModel.find({ formAssignmentId: { $in: assignmentIds }, evaluatorId: member.id })
            .select("formAssignmentId status lockedAt lockReason startedLate discarded timer")
            .lean(),
        loadAvailabilityContext(assignmentIds),
        loadConflictedPairs(assignments.map((a) => ({ projectId: a.projectId, gradedEvaluators: [{ userId: member.id }] }))),
        EvaluationModel.find({
            formAssignmentId: { $in: assignmentIds },
            evaluatorId: { $ne: member.id },
            status: "completed",
            discarded: { $ne: true },
        })
            .select("formAssignmentId evaluatorId")
            .sort({ submittedAt: -1 })
            .lean(),
    ]);

    // "Já avaliaram": total por vínculo + avatares dos 5 mais recentes (externo sem conta só entra no total).
    const EVALUATED_BY_PREVIEW = 5;
    const completedByAssignment = new Map<string, string[]>();
    for (const row of completedByOthers) {
        const list = completedByAssignment.get(String(row.formAssignmentId)) ?? [];
        list.push(row.evaluatorId ? String(row.evaluatorId) : "");
        completedByAssignment.set(String(row.formAssignmentId), list);
    }
    const previewUserIds = [
        ...new Set([...completedByAssignment.values()].flatMap((ids) => ids.filter(Boolean).slice(0, EVALUATED_BY_PREVIEW))),
    ];
    const userById = await userRepo.findUsersByIdsLean(previewUserIds);
    const evaluatedByOf = (assignmentId: string): OpenAssignmentFormDto["evaluatedBy"] => {
        const ids = completedByAssignment.get(assignmentId) ?? [];
        return {
            count: ids.length,
            members: ids
                .filter(Boolean)
                .slice(0, EVALUATED_BY_PREVIEW)
                .map((id) => ({ id, name: userById.get(id)?.name ?? "", avatarUrl: userById.get(id)?.avatar || null })),
        };
    };

    const projectById = new Map(projects.map((p) => [String(p._id), p]));
    const formById = new Map(forms.map((f) => [String(f._id), f]));
    const mineByAssignment = new Map(mine.map((e) => [String(e.formAssignmentId), e]));
    const now = new Date();

    const byProject = new Map<string, OpenAssignmentProjectDto>();
    for (const assignment of assignments) {
        const projectId = String(assignment.projectId);
        const project = projectById.get(projectId);
        const form = formById.get(String(assignment.formId));
        if (!project || !form || conflicts.has(conflictKey(projectId, member.id))) continue;

        const id = String(assignment._id);
        const context = availability.get(id);
        const open = evaluateAvailability(context?.restricted ?? true, context?.window, now);
        const evaluation = mineByAssignment.get(id);
        const slotsLeft = countSlotsLeft(assignment.openEvaluatorsLimit, evaluatorsOf(assignment).length);
        // Quem já consta na lista não ocupa vaga nova ao criar a avaliação.
        const takesSlot = !evaluation && !isListed(assignment, member.id);
        // Vagas encerradas: some da lista de quem ainda não estava no vínculo.
        if (takesSlot && assignment.openClosedAt) continue;

        if (takesSlot && slotsLeft === 0) {
            pushForm(byProject, project, projectId, {
                ...toForm(id, form, "full", 0, null, null, context?.window),
                evaluatedBy: evaluatedByOf(id),
            });
            continue;
        }
        const state = evaluation ? "mine" : open.reason === "before_session" ? "scheduled" : "available";
        const status = evaluation ? deriveEvaluationStatus(evaluation.status, open) : null;
        pushForm(
            byProject,
            project,
            projectId,
            { ...toForm(id, form, state, takesSlot ? slotsLeft : null, evaluation, status, context?.window), evaluatedBy: evaluatedByOf(id) },
        );
    }

    return { projects: [...byProject.values()].sort((a, b) => a.projectName.localeCompare(b.projectName, "pt-BR")) };
};

/**
 * Desistir da vaga de um vínculo aberto: apaga a PRÓPRIA avaliação e tira o usuário de `gradedEvaluators`, liberando a
 * vaga. Só antes de começar a responder (`scheduled`/`available` — inclui a atrasada, que é derivada): depois disso há
 * respostas/anexos e a avaliação fica registrada (mesma regra de quem sai do evento, ver evaluatorRemoval.service).
 * Avaliação feita por convite (`invite`) não é vaga do vínculo e não entra aqui.
 */
export const releaseClaimService = async (opts: { event: ClaimEvent; formAssignmentId: string; uid: string }): Promise<void> => {
    const { event, formAssignmentId, uid } = opts;
    const member = event.members?.find((m) => m.uid === uid);
    if (!member) throw new ForbiddenError("Você não é membro deste evento.", "INSUFFICIENT_EVENT_PERMISSION");

    const eventBlock = getEvaluationEventBlock(event);
    if (eventBlock) throw new ConflictError(eventBlock.message, eventBlock.code);

    const assignment = await FormAssignmentRepository.findById(formAssignmentId);
    if (!assignment || String(assignment.eventId) !== event.id) {
        throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento.");
    }
    if (assignment.accessMode !== "open") {
        throw new ConflictError("Só dá para desistir de um vínculo aberto — fale com a organização.", "ASSIGNMENT_NOT_OPEN");
    }

    const evaluation = await EvaluationModel.findOne({ formAssignmentId, evaluatorId: member.id, invite: null })
        .select("status")
        .lean();
    if (!evaluation) throw new NotFoundError("Você não tem avaliação neste vínculo.");

    const startedMessage = "Você já começou a responder — a avaliação fica registrada e não dá mais para desistir da vaga.";
    if (!EVALUATION_PENDING_STATUSES.includes(evaluation.status)) throw new ConflictError(startedMessage, "EVALUATION_ALREADY_STARTED");

    // O filtro pelo status fecha a corrida com o primeiro autosave (que muda para in_progress).
    const deleted = await EvaluationModel.deleteOne({ _id: evaluation._id, status: { $in: EVALUATION_PENDING_STATUSES } });
    if (deleted.deletedCount === 0) throw new ConflictError(startedMessage, "EVALUATION_ALREADY_STARTED");
    await FormAssignmentRepository.pullEvaluator([formAssignmentId], member.id);

    void notifyEvaluationChange({
        eventId: event.id,
        evaluationId: String(evaluation._id),
        projectId: String(assignment.projectId),
        formId: String(assignment.formId),
        actingUid: uid,
        kind: "evaluation-released",
        subType: "evaluation_released",
    });
};

/**
 * Encerrar/reabrir as vagas de vínculos abertos (gestão de avaliações, evento em andamento). Encerrar bloqueia
 * avaliador NOVO — quem já está no vínculo segue avaliando. Sem `formAssignmentIds` age só nos vínculos com ao menos
 * 1 avaliação concluída ("Encerrar vagas abertas" do live). Com ids (ação explícita num vínculo) encerra mesmo sem
 * concluída — o front pede aceite —, e o vínculo vazio encerrado deixa de contar como avaliação prevista.
 */
export const setOpenAssignmentsClosedService = async (opts: {
    event: ClaimEvent & { name?: string };
    uid: string;
    closed: boolean;
    formAssignmentIds?: string[];
}): Promise<{ updated: number }> => {
    const { event, uid, closed } = opts;
    const eventBlock = getEvaluationEventBlock(event);
    if (eventBlock) throw new ConflictError(eventBlock.message, eventBlock.code);

    const requested = new Set(opts.formAssignmentIds ?? []);
    const explicit = requested.size > 0;
    const open = (await FormAssignmentRepository.findRawByEvent(event.id)).filter(
        (a) => a.accessMode === "open" && (!explicit || requested.has(String(a._id))),
    );
    if (explicit && open.length !== requested.size) throw new NotFoundError("Vínculo aberto não encontrado neste evento.");

    let targets = open.filter((a) => !!a.openClosedAt !== closed);
    if (closed && !explicit && targets.length > 0) {
        const withCompleted = await EvaluationsRepository.findFormAssignmentIdsWithStatuses(
            targets.map((a) => String(a._id)),
            ["completed"],
        );
        targets = targets.filter((a) => withCompleted.has(String(a._id)));
    }
    if (targets.length === 0) return { updated: 0 };

    const ids = targets.map((a) => String(a._id));
    const actingUser = await userRepo.findUserByUid(uid);
    await FormAssignmentRepository.setOpenClosed(ids, closed ? { at: new Date(), by: actingUser?._id ?? null } : null);

    const single = targets.length === 1 ? targets[0] : null;
    const [project, form] = single
        ? await Promise.all([
              ProjectModel.findById(single.projectId).select("name").lean(),
              FormModel.findById(single.formId).select("title").lean(),
          ])
        : [null, null];
    const verb = closed ? "encerradas" : "reabertas";
    const message = single
        ? `Vagas de ${bold(form?.title ?? "")} no projeto ${bold(project?.name ?? "")} ${verb}.`
        : `Vagas de ${targets.length} vínculos abertos ${verb}.`;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    try {
        await recordEventActivity({
            eventId: event.id,
            kind: closed ? "open-assignment-closed" : "open-assignment-reopened",
            scope: "evaluation",
            message,
            entity: { type: "evaluation", label: form?.title ?? event.name ?? "" },
            actor,
            resources: single ? { projectId: String(single.projectId), formId: String(single.formId) } : undefined,
        });
        for (const id of ids) emitResourceSocket(event.id, "form_assignment", "form_assignment_updated", id, actor?.id ?? uid);
        scheduleEventProgress(event.id);
        // Encerrar a última vaga pode ser o que faltava para "todas as avaliações concluídas".
        if (closed) await recordAllEvaluationsCompletedIfDone(event.id);
    } catch (err) {
        console.error("(setOpenAssignmentsClosed) Falha ao registrar activity/emitir socket:", err);
    }
    return { updated: ids.length };
};
