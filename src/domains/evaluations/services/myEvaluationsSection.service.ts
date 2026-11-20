import { NotFoundError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { EvaluationModel } from "../models/evaluation.model";
import type { MyEvaluationsSection } from "../dtos/myEvaluationsSection.dto";
import { loadAvailabilityContext } from "./evaluation.service";
import { deriveEvaluationStatus, evaluateAvailability, isNotStartedStatus } from "../utils/evaluationAvailability.helper";
import { countAnsweredQuestions, countFormQuestions, resolveEventEndIso } from "../utils/evaluationListItem.helper";
import { buildMyEvaluationsSection, type MyEvaluationsSectionRow } from "../utils/myEvaluationsSection.helper";

const toIso = (value: Date | string | null | undefined) => (value ? new Date(value).toISOString() : null);

/**
 * `GET /evaluations/mine/section` — estado (live/upcoming/done/empty) + conteúdo do topo de "Minhas Avaliações".
 * Lê todas as avaliações de evento do próprio avaliador (sem as descartadas) e resolve nomes/janelas em lote.
 */
export const getMyEvaluationsSectionService = async (requesterUid: string): Promise<MyEvaluationsSection> => {
  const selfId = await resolveUserObjectId(requesterUid);
  if (!selfId) throw new NotFoundError("Usuário não encontrado.");

  const evaluations = await EvaluationModel.find({ evaluatorId: selfId, contextType: "event", discarded: { $ne: true } }).lean().exec();
  const unique = (pick: (e: (typeof evaluations)[number]) => unknown) =>
    Array.from(new Set(evaluations.map((e) => pick(e)).filter(Boolean).map(String)));

  const [projects, forms, events, availability] = await Promise.all([
    ProjectModel.find({ _id: { $in: unique((e) => e.projectId) } }).select("name image.url").lean().exec(),
    FormModel.find({ _id: { $in: unique((e) => e.formId) } }).select("title sections").lean().exec(),
    AcademicEventModel.find({ _id: { $in: unique((e) => e.eventId) } })
      .select("name status isDeleted isArchived effectiveStartAt effectiveEndAt extendedEndAt")
      .lean()
      .exec(),
    loadAvailabilityContext(evaluations.filter((e) => isNotStartedStatus(e.status)).map((e) => String(e.formAssignmentId))),
  ]);
  const projectById = new Map(projects.map((p) => [String(p._id), p]));
  const formById = new Map(forms.map((f) => [String(f._id), f]));
  const eventById = new Map(events.map((e) => [String(e._id), e]));

  const now = new Date();
  const rows: MyEvaluationsSectionRow[] = [];
  for (const evaluation of evaluations) {
    const event = eventById.get(String(evaluation.eventId));
    if (!event || event.isDeleted) continue;

    const entry = isNotStartedStatus(evaluation.status) ? availability.get(String(evaluation.formAssignmentId)) : undefined;
    const window = entry?.window ?? null;
    const project = projectById.get(String(evaluation.projectId)) as { name?: string; image?: { url?: string } | null } | undefined;
    const form = formById.get(String(evaluation.formId));

    rows.push({
      id: String(evaluation._id),
      projectId: String(evaluation.projectId),
      projectName: project?.name ?? null,
      projectImageUrl: project?.image?.url ?? null,
      formTitle: form?.title ?? null,
      eventId: String(evaluation.eventId),
      eventName: event.name ?? null,
      eventStatus: event.status ?? null,
      eventArchived: event.isArchived === true,
      status: entry ? deriveEvaluationStatus(evaluation.status, evaluateAvailability(entry.restricted, window, now)) : evaluation.status,
      answeredCount: countAnsweredQuestions(evaluation.answers, form?.sections),
      questionsTotal: countFormQuestions(form?.sections, evaluation.answers),
      startsAt: toIso(window?.startsAt ?? evaluation.scheduledAt ?? event.effectiveStartAt),
      endsAt: toIso(window?.endsAt),
      deadlineAt: resolveEventEndIso(event),
      sessionTitle: window?.title ?? null,
      sessionLocation: window?.location ?? null,
      locked: !!evaluation.lockedAt,
      // Data de envio nas concluídas (`submittedAt`; legadas sem o campo caem em `updatedAt`).
      updatedAt: toIso(evaluation.submittedAt ?? evaluation.updatedAt) ?? toIso(evaluation.createdAt) ?? now.toISOString(),
    });
  }

  return buildMyEvaluationsSection(rows, now);
};
