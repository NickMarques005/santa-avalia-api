import { BadRequestError, NotFoundError } from "@utils/errors";
import { FormAssignmentRepository } from "../repositories/formAssignment.repository";
import { FormAssignment } from "@app-types/features/formAssignment/formAssignment.types";
import { IFormAssignedEvaluator } from "@domains/formAssignments/models/formAssignment.model.types";
import { EventMember } from "@app-types/features/event/event.types";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { syncEvaluationsAfterAssignmentEdit } from "@domains/evaluations/services/evaluation.service";
import { AssignmentEditEvent, EvaluatorsDiff, describeAssignmentChanges, diffAssignedEvaluators, resolveAccessModeChange, type AccessMode } from "../helpers/assignmentEdit.helper";
import { assertEvaluatorsCanGrade, type GradeCheckEventLike } from "../helpers/evaluatorGrade.helper";
import * as projectRepo from "@domains/projects/repositories/project.repository";
import * as formRepo from "@domains/forms/repositories/form.repository";
import { assertChangedSchedulesWithinWindow, assertNoConflictOfInterest, assertPublishedAssignmentEditAllowed, assertRemovedEvaluatorsHaveNoStartedEvaluations, fmt, notifyFormAssignmentChange, resolveEvaluatorSnapshots } from "./formAssignment.shared";

export const updateFormAssignmentService = async (
  id: string,
  eventId: string,
  updates: {
    gradedEvaluators?: { userId: string; scheduledAt?: string | null; consolidationWeight?: number | null }[];
    accessMode?: "restricted" | "open";
    openEvaluatorsLimit?: number;
    restrictedToSessionPeriod?: boolean;
    relativeWeight?: number | null;
  },
  eventMembers: EventMember[],
  updatedBy?: string | null,
  /** Estado do evento (`req.event`) — projeto publicado só aceita edição com o evento ainda aberto (ver assignmentEdit.helper). */
  event?: (AssignmentEditEvent & Partial<GradeCheckEventLike>) | null,
): Promise<FormAssignment> => {
  const existing = await FormAssignmentRepository.findById(id);
  if (!existing || String(existing.eventId) !== eventId) {
    throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento.");
  }
  const project = await projectRepo.findActiveProjectSelect(existing.projectId, "name groupMembers isPublished");
  const published = project?.isPublished === true;
  if (published) assertPublishedAssignmentEditAllowed(existing, updates, event);

  const payload: Record<string, unknown> = {};
  let diff: EvaluatorsDiff<IFormAssignedEvaluator> | null = null;
  if (updates.gradedEvaluators) {
    const snapshots = resolveEvaluatorSnapshots(eventMembers, updates.gradedEvaluators);
    if (project) await assertNoConflictOfInterest(project, snapshots);
    diff = diffAssignedEvaluators<IFormAssignedEvaluator>(existing.gradedEvaluators ?? [], snapshots);
    // Só quem está sendo ADICIONADO: um designado antigo cujo cargo perdeu `canGrade` não trava a edição do resto.
    assertEvaluatorsCanGrade(event?.members ? (event as GradeCheckEventLike) : null, diff.added.map((e) => String(e.userId)));
    await assertRemovedEvaluatorsHaveNoStartedEvaluations(id, diff.removed);
    if (published) {
      await assertChangedSchedulesWithinWindow(id, existing, diff, updates.restrictedToSessionPeriod, event);
    }
    payload.gradedEvaluators = snapshots;
  }
  if (updates.accessMode) payload.accessMode = updates.accessMode;
  if (updates.openEvaluatorsLimit !== undefined) {
    const evaluatorCount = (payload.gradedEvaluators as unknown[] | undefined)?.length ?? existing.gradedEvaluators?.length ?? 0;
    if ((updates.accessMode ?? existing.accessMode) === "open" && updates.openEvaluatorsLimit < evaluatorCount) {
      throw new BadRequestError(
        `O limite (${updates.openEvaluatorsLimit}) não pode ser menor que os ${evaluatorCount} avaliadores já no vínculo.`,
        "OPEN_LIMIT_BELOW_EVALUATORS",
      );
    }
    payload.openEvaluatorsLimit = updates.openEvaluatorsLimit;
  }
  if (updates.restrictedToSessionPeriod !== undefined) {
    payload.restrictedToSessionPeriod = updates.restrictedToSessionPeriod;
  }
  if (updates.relativeWeight !== undefined) payload.relativeWeight = updates.relativeWeight;

  const updatedByOid = await resolveUserObjectId(updatedBy);
  const updated = await FormAssignmentRepository.updateById(id, { ...payload, updatedBy: updatedByOid });
  if (!updated) throw new NotFoundError("Vínculo formulário×projeto não encontrado.");

  const assignmentOut = fmt<FormAssignment>(updated);
  const form = await formRepo.findFormByIdSelect(assignmentOut.formId, "title");
  const changes = describeAssignmentChanges({
    diff: diff ?? { added: [], removed: [], rescheduled: [] },
    accessMode: { from: existing.accessMode, to: updates.accessMode },
    restrictedToSessionPeriod: { from: existing.restrictedToSessionPeriod ?? true, to: updates.restrictedToSessionPeriod },
    timezone: event?.period?.timezone,
  });
  notifyFormAssignmentChange(
    assignmentOut,
    form?.title ?? "",
    project?.name ?? "",
    updatedBy,
    "form_assignment_updated",
    "form-assignment-updated",
    changes.join("; "),
  );

  if (published && diff && event) {
    await syncEvaluationsAfterAssignmentEdit({
      event: { id: eventId, name: event.name ?? "", status: event.status, timezone: event.period?.timezone },
      projectId: String(existing.projectId),
      assignmentId: id,
      hasAddedEvaluators: diff.added.length > 0,
      removedEvaluatorIds: diff.removed.map((e) => String(e.userId)),
      rescheduled: diff.rescheduled.map((r) => ({ evaluatorId: String(r.evaluator.userId), scheduledAt: r.to })),
    });
  }
  return assignmentOut;
};

export interface BulkUpdateAccessModeResult {
  updatedIds: string[];
  /** Já estavam no modo pedido. */
  unchangedIds: string[];
  /** Recusados pela mesma regra da edição individual (ver resolveAccessModeChange). */
  skipped: { id: string; reason: string }[];
  notFoundIds: string[];
}

/**
 * Troca o modo de acesso (aberto/restrito) de vários vínculos de uma vez. Cada vínculo segue a regra da edição
 * individual (resolveAccessModeChange); os recusados não abortam o lote. Avaliações não mudam: quem já está no
 * vínculo continua nele nos dois sentidos.
 */
export const bulkUpdateAccessModeService = async (
  assignmentIds: string[],
  accessMode: AccessMode,
  eventId: string,
  updatedBy?: string | null,
  event?: AssignmentEditEvent | null,
): Promise<BulkUpdateAccessModeResult> => {
  const found = await FormAssignmentRepository.findByIdsForEvent(assignmentIds, eventId);
  const foundIds = new Set(found.map((a) => String(a._id)));
  const publishedProjectIds = await FormAssignmentRepository.findPublishedProjectIds(found.map((a) => a.projectId));

  const result: BulkUpdateAccessModeResult = {
    updatedIds: [],
    unchangedIds: [],
    skipped: [],
    notFoundIds: assignmentIds.filter((id) => !foundIds.has(id)),
  };
  const toUpdate: { assignment: (typeof found)[number]; payload: { accessMode: AccessMode; openEvaluatorsLimit?: number } }[] = [];

  for (const assignment of found) {
    const id = String(assignment._id);
    const change = resolveAccessModeChange(assignment, accessMode, {
      projectPublished: publishedProjectIds.has(String(assignment.projectId)),
      event,
    });
    if (change.kind === "unchanged") result.unchangedIds.push(id);
    else if (change.kind === "skip") result.skipped.push({ id, reason: change.reason });
    else {
      const { kind: _kind, ...payload } = change;
      toUpdate.push({ assignment, payload });
    }
  }
  if (toUpdate.length === 0) return result;

  const updatedByOid = await resolveUserObjectId(updatedBy);
  await Promise.all(
    toUpdate.map(({ assignment, payload }) =>
      FormAssignmentRepository.updateById(String(assignment._id), { ...payload, updatedBy: updatedByOid }),
    ),
  );
  result.updatedIds = toUpdate.map(({ assignment }) => String(assignment._id));

  const [forms, projects] = await Promise.all([
    formRepo.findFormsByIdsSelect([...new Set(toUpdate.map(({ assignment }) => String(assignment.formId)))], "title"),
    projectRepo.findProjectsByIdsSelect([...new Set(toUpdate.map(({ assignment }) => String(assignment.projectId)))], "name"),
  ]);
  const formTitleById = new Map(forms.map((f) => [String(f._id), f.title]));
  const projectNameById = new Map(projects.map((p) => [String(p._id), p.name]));

  for (const { assignment, payload } of toUpdate) {
    const changes = describeAssignmentChanges({
      diff: { added: [], removed: [], rescheduled: [] },
      accessMode: { from: assignment.accessMode, to: accessMode },
    });
    notifyFormAssignmentChange(
      fmt<FormAssignment>({ ...assignment, ...payload }),
      formTitleById.get(String(assignment.formId)) ?? "",
      projectNameById.get(String(assignment.projectId)) ?? "",
      updatedBy,
      "form_assignment_updated",
      "form-assignment-updated",
      changes.join("; "),
    );
  }
  return result;
};
