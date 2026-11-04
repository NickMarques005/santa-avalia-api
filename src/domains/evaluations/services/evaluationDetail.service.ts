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
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { deriveEvaluationStatus, evaluateAvailability, type SessionWindow } from "../utils/evaluationAvailability.helper";
import { resolveEvaluationEditBlock } from "../utils/evaluationEditAccess.helper";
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
    if (found.contextType !== "event" || !found.eventId) {
        throw new BadRequestError("O detalhe de avaliação de apresentação ainda não está disponível.");
    }

    const [selfId, event] = await Promise.all([resolveUserObjectId(requesterUid), getEventWithMembers(String(found.eventId))]);
    if (!event) throw new NotFoundError("Evento não encontrado.");

    const viewerId = selfId ? String(selfId) : "";
    const isSelf = viewerId !== "" && String(found.evaluatorId) === viewerId;
    const canManage = checkEventPermission(event, requesterUid, "canManageEvaluations");
    if (!isSelf && !canManage) throw new ForbiddenError("Sem permissão para gerenciar esta avaliação.");

    const formAssignmentId = String(found.formAssignmentId);
    const [form, project, assignment, sessionAssignment, roundEvaluations] = await Promise.all([
        FormModel.findById(found.formId).lean(),
        ProjectModel.findById(found.projectId).select(PROJECT_FIELDS).lean(),
        FormAssignmentRepository.findById(formAssignmentId),
        ProjectSessionAssignmentRepository.findByFormAssignmentId(formAssignmentId),
        EvaluationsRepository.findStatusesByFormAssignmentAndRound(formAssignmentId, found.round),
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
    const { formAssignment, assignedEvaluators } = buildAssignmentView(fmt<any>(assignment), { viewerId, canManage }, roundEvaluations);

    // `status` derivado da janela (scheduled/available); quem edita é decidido pelo status PERSISTIDO — igual ao assertEditable.
    const derivedStatus = deriveEvaluationStatus(found.status, evaluateAvailability(sessionContext.restricted, sessionContext.window, now));
    const evaluation: Evaluation = { ...fmt<Evaluation>(found), status: derivedStatus };

    // Só para o próprio avaliador: `null` = quem gerencia olhando a avaliação de outro (não edita por ela).
    const memberIds = new Set([...(event.memberIds ?? []), ...(event.organizerIds ?? [])].map(String));
    const edit = isSelf
        ? (() => {
              const block = resolveEvaluationEditBlock({
                  event: { status: event.status, isArchived: (event as { isArchived?: boolean }).isArchived, isMember: memberIds.has(viewerId) },
                  evaluation: found,
                  session: sessionContext,
                  now,
              });
              return { allowed: block === null, code: block?.code ?? null, message: block?.message ?? null, details: block?.details ?? null };
          })()
        : null;

    const projectResultAccess = canManage ? "released" : resolveProjectResultAccess(event, isSelf && found.status === "completed");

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
        },
    };
};
