import { BadRequestError, ForbiddenError, NotFoundError } from "@utils/errors";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import type { Evaluation } from "@app-types/features/evaluation/evaluation.types";
import { UserModel } from "@domains/users/models/user.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentation-project.model";
import {
    canRevisePresentationEvaluation,
    getPresentationEvaluationBlock,
    isPresentationParticipant,
    loadPresentationEvaluationContext,
} from "@domains/presentations/helpers/presentationEvaluationAccess.helper";
import { loadPresentationForActor } from "@domains/presentations/helpers/presentationAccess.helper";
import { toEvaluationTimerView } from "@domains/evaluations/utils/evaluationTimer.helper";
import type { IEvaluationTimer } from "@app-types/models/evaluation.model.types";
import { EvaluationModel } from "../models/evaluation.model";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { deriveEvaluationStatus, evaluateAvailability, type SessionWindow } from "../utils/evaluationAvailability.helper";
import { resolveEvaluationEditBlock } from "../utils/evaluationEditAccess.helper";
import { resolveNoShowUndoBlock, resolvePresentationNoShowUndoBlock } from "../utils/noShowUndo.helper";
import { resolveProjectResultAccess, toEvaluatorView } from "../utils/evaluationVisibility.helper";
import {
    buildAssignmentView,
    buildAvailabilityView,
    buildEvaluationFormView,
    buildEventSummary,
    buildOccurrence,
    buildTeamMembers,
} from "../utils/evaluationDetail.helper";

const fmt = <T = unknown>(doc: unknown): T => formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

type FoundEvaluation = NonNullable<Awaited<ReturnType<typeof EvaluationsRepository.findEvaluationById>>>;

/**
 * Bundle da avaliação de APRESENTAÇÃO no mesmo formato do de evento (a tela de avaliar é a mesma): sem evento,
 * sessão nem janela; o "vínculo" é o par projeto×form (o `formAssignmentId` sintético gerado ao iniciar) e os
 * avaliadores dele são os participantes. Abre o próprio avaliador e quem gerencia a apresentação (que só lê).
 * Resultado do projeto: gestão sempre; avaliador depois de encerrada e se enviou a própria (sem "não liberado").
 */
const getPresentationEvaluationDetail = async (found: FoundEvaluation, requesterUid: string) => {
    const [selfId, presentation] = await Promise.all([
        resolveUserObjectId(requesterUid),
        loadPresentationEvaluationContext(found.presentationId),
    ]);
    if (!presentation || presentation.isDeleted) throw new NotFoundError("Apresentação não encontrada.");
    const viewerId = selfId ? String(selfId) : "";
    const isSelf = viewerId !== "" && !!found.evaluatorId && String(found.evaluatorId) === viewerId;
    // O avaliador sempre abre a própria (mesmo se saiu da apresentação: só lê); outra pessoa só se gerenciar.
    const canManage = isSelf
        ? String(presentation.creatorId) === viewerId ||
          !!presentation.participants?.some((p) => String(p.userId) === viewerId && p.canManage)
        : (await loadPresentationForActor(requesterUid, String(found.presentationId), "manage").catch(() => {
              throw new ForbiddenError("Sem permissão para ver esta avaliação.");
          })).canManage;
    const projectResultAccess = canManage
        ? ("released" as const)
        : presentation.status !== "finished"
          ? ("after_event_end" as const)
          : found.status === "completed"
            ? ("released" as const)
            : ("needs_submission" as const);

    const [form, project, pairEvaluations] = await Promise.all([
        FormModel.findById(found.formId).lean(),
        PresentationProjectModel.findById(found.projectId).select("name description image.url groupMembers").lean(),
        EvaluationModel.find({ formAssignmentId: found.formAssignmentId }).select("evaluatorId status discarded").lean(),
    ]);
    if (!form) throw new NotFoundError("Formulário desta avaliação não foi encontrado.");
    if (!project) throw new NotFoundError("Projeto desta avaliação não foi encontrado.");

    const evaluators = await UserModel.find({ _id: { $in: pairEvaluations.map((row) => row.evaluatorId) } })
        .select("name avatar role")
        .lean();
    const { formAssignment, assignedEvaluators } = buildAssignmentView(
        {
            id: found.formAssignmentId,
            formId: found.formId,
            projectId: found.projectId,
            eventId: "",
            accessMode: "restricted",
            restrictedToSessionPeriod: false,
            gradedEvaluators: evaluators.map((user) => ({
                userId: user._id,
                name: user.name,
                avatarUrl: (user as { avatar?: string | null }).avatar ?? null,
                role: (user as { role?: string }).role,
            })),
        },
        { viewerId, canManage },
        pairEvaluations,
    );

    const block =
        getPresentationEvaluationBlock(presentation, viewerId, String(found.projectId)) ??
        resolveEvaluationEditBlock({ event: null, evaluation: found, session: null });
    // Integrante do grupo da apresentação é aluno (sem id próprio): o índice serve de id estável na tela.
    const teamMembers = buildTeamMembers(
        ((project as { groupMembers?: { name?: string; isLeader?: boolean }[] }).groupMembers ?? []).map((member, index) => ({
            ...member,
            id: `member-${index}`,
        })),
    );

    return {
        evaluation: toEvaluatorView({ ...fmt<Evaluation>(found), timer: toEvaluationTimerView((found as { timer?: IEvaluationTimer | null }).timer) }),
        form: buildEvaluationFormView(withFormSnapshotUrl(fmt<Record<string, any>>(form)) as Record<string, any>),
        event: null,
        presentation: {
            id: String(presentation._id),
            name: presentation.name,
            status: presentation.status,
            // Cronômetro desta avaliação ("Tempo por projeto"), controlado no cabeçalho da tela de avaliar.
            timer: toEvaluationTimerView((found as { timer?: IEvaluationTimer | null }).timer),
        },
        project: {
            id: String(project._id),
            name: project.name,
            description: project.description ?? null,
            imageUrl: project.image?.url ?? null,
            eventId: null,
            disciplineIds: [],
            isPublished: true,
            groupMembers: teamMembers,
        },
        formAssignment,
        occurrence: null,
        teamMembers,
        assignedEvaluators,
        availability: buildAvailabilityView({ restricted: false, window: null }, new Date()),
        // Quem gerencia olhando a avaliação de outro só lê (`null`, como no evento).
        edit: isSelf
            ? { allowed: block === null, code: block?.code ?? null, message: block?.message ?? null, details: block?.details ?? null }
            : null,
        // "Revisar após enviar": a enviada aceita um novo envio (sem autosave) até a apresentação encerrar.
        revision: {
            enabled: presentation.status === "in_progress" && presentation.settings?.evaluation?.allowEditAfterSubmit !== false,
            allowed: isSelf && canRevisePresentationEvaluation(presentation, found),
        },
        viewer: {
            isEvaluator: isSelf,
            canManage,
            canViewProjectResult: projectResultAccess === "released",
            projectResultAccess,
            // Quem marcou (ou a gestão) desfaz enquanto a apresentação estiver em andamento
            canUndoNoShow:
                found.status === "no_show" &&
                resolvePresentationNoShowUndoBlock({
                    status: found.status,
                    noShowById: found.noShowById,
                    selfId: viewerId,
                    presentationStatus: presentation.status,
                    isParticipant: !!viewerId && isPresentationParticipant(presentation, viewerId),
                    canManage,
                }) === null,
        },
    };
};

/**
 * Só o que a tela de avaliar precisa do projeto. A projeção do Mongo já deixa e-mail/RA do grupo de fora — eles
 * nunca chegam sequer à memória deste serviço.
 */
const PROJECT_FIELDS = "name description image.url eventId disciplineIds isPublished groupMembers.id groupMembers.name groupMembers.avatar groupMembers.isLeader";

/**
 * `GET /evaluations/:id/detail` — o bundle que a tela de avaliar/ver/resultados consome num fetch só: avaliação,
 * formulário, evento, projeto, vínculo, sessão, equipe e avaliadores, mais `edit` (se o avaliador pode editar AGORA e,
 * se não, por quê — a mesma decisão do autosave/submit) e `availability` (janela da sessão).
 *
 * Quem pede: o próprio avaliador (vê só a PRÓPRIA entrada no vínculo, sem pesos nem o motivo de um descarte) ou quem
 * gerencia avaliações do evento (vê tudo). Só avaliação de EVENTO; apresentação é a Fase C.
 */
export const getEvaluationDetailService = async (id: string, requesterUid: string) => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    if (found.contextType === "presentation") return getPresentationEvaluationDetail(found, requesterUid);
    if (!found.eventId) throw new BadRequestError("Avaliação sem evento.");

    const [selfId, event] = await Promise.all([resolveUserObjectId(requesterUid), getEventWithMembers(String(found.eventId))]);
    if (!event) throw new NotFoundError("Evento não encontrado.");

    const viewerId = selfId ? String(selfId) : "";
    const isSelf = viewerId !== "" && String(found.evaluatorId) === viewerId;
    const canManage = checkEventPermission(event, requesterUid, "canManageEvaluations");
    if (!isSelf && !canManage) throw new ForbiddenError("Sem permissão para gerenciar esta avaliação.");

    const formAssignmentId = String(found.formAssignmentId);
    const [form, project, assignment, sessionAssignment, assignmentEvaluations] = await Promise.all([
        FormModel.findById(found.formId).lean(),
        ProjectModel.findById(found.projectId).select(PROJECT_FIELDS).lean(),
        FormAssignmentRepository.findById(formAssignmentId),
        ProjectSessionAssignmentRepository.findByFormAssignmentId(formAssignmentId),
        EvaluationsRepository.findStatusesByFormAssignment(formAssignmentId),
    ]);
    if (!form) throw new NotFoundError("Formulário desta avaliação não foi encontrado.");
    if (!project) throw new NotFoundError("Projeto desta avaliação não foi encontrado.");
    if (!assignment) throw new NotFoundError("Vínculo formulário×projeto desta avaliação não foi encontrado.");
    const session = sessionAssignment ? await EventSessionRepository.findById(String(sessionAssignment.eventSessionId)) : null;

    const sessionContext: { restricted: boolean; window: SessionWindow | null } = {
        restricted: assignment.restrictedToSessionPeriod ?? true,
        window: session ? { startsAt: session.startsAt, endsAt: session.endsAt } : null,
    };
    const now = new Date();

    const teamMembers = buildTeamMembers((project as { groupMembers?: unknown[] }).groupMembers as never);
    const { formAssignment, assignedEvaluators } = buildAssignmentView(fmt<any>(assignment), { viewerId, canManage }, assignmentEvaluations);

    // `status` derivado da janela (scheduled/available); quem edita é decidido pelo status PERSISTIDO — igual ao assertEditable.
    const derivedStatus = deriveEvaluationStatus(found.status, evaluateAvailability(sessionContext.restricted, sessionContext.window, now));
    const evaluation: Evaluation = {
        ...fmt<Evaluation>(found),
        status: derivedStatus,
        timer: toEvaluationTimerView((found as { timer?: IEvaluationTimer | null }).timer),
    };

    // Só para o próprio avaliador: `null` = quem gerencia olhando a avaliação de outro (não edita por ela).
    const memberIds = new Set([...(event.memberIds ?? []), ...(event.organizerIds ?? [])].map(String));
    const edit = isSelf
        ? (() => {
              const block = resolveEvaluationEditBlock({
                  event: { status: event.status, isArchived: (event as { isArchived?: boolean }).isArchived, isMember: memberIds.has(viewerId), viaInvite: !!found.invite?.inviteId },
                  evaluation: found,
                  session: sessionContext,
                  now,
              });
              return { allowed: block === null, code: block?.code ?? null, message: block?.message ?? null, details: block?.details ?? null };
          })()
        : null;

    const projectResultAccess = canManage ? "released" : resolveProjectResultAccess(event, isSelf && found.status === "completed");
    // O próprio avaliador pode desfazer o "não compareceu" que marcou (até o fim da sessão).
    const canUndoNoShow =
        isSelf &&
        found.status === "no_show" &&
        resolveNoShowUndoBlock({
            status: found.status,
            noShowById: found.noShowById,
            noShowAt: found.noShowAt,
            selfId: viewerId,
            event: event as { status?: string; isArchived?: boolean },
            isMember: memberIds.has(viewerId),
            session: sessionContext,
            now,
        }) === null;

    return {
        // O motivo de um descarte é do organizador: sai da visão do avaliador (também quando ele nem gerencia).
        evaluation: isSelf && !canManage ? toEvaluatorView(evaluation) : evaluation,
        form: buildEvaluationFormView(withFormSnapshotUrl(fmt<Record<string, any>>(form)) as Record<string, any>),
        event: buildEventSummary(event as never),
        project: {
            id: String((project as { _id: unknown })._id),
            name: (project as { name: string }).name,
            description: (project as { description?: string | null }).description ?? null,
            imageUrl: (project as { image?: { url?: string | null } }).image?.url ?? null,
            eventId: String(found.eventId),
            disciplineIds: ((project as { disciplineIds?: unknown[] }).disciplineIds ?? []).map(String),
            isPublished: (project as { isPublished?: boolean }).isPublished === true,
            groupMembers: teamMembers,
        },
        formAssignment,
        occurrence: buildOccurrence(session ? fmt<never>(session) : null),
        teamMembers,
        assignedEvaluators,
        availability: buildAvailabilityView(sessionContext, now),
        edit,
        // `projectResultAccess`: por que o avaliador pode (ou ainda não pode) abrir o resultado consolidado do projeto
        // (evaluation.resultsVisibleToEvaluators); a gestão sempre pode.
        viewer: {
            isEvaluator: isSelf,
            canManage,
            canViewProjectResult: projectResultAccess === "released",
            projectResultAccess,
            canUndoNoShow,
        },
    };
};
