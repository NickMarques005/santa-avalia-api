import { Types } from "mongoose";
import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { FormAssignmentRepository } from "../repositories/formAssignment.repository";
import { FormAssignment } from "@app-types/features/formAssignment/formAssignment.types";
import { EventMember } from "@app-types/features/event/event.types";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { checkAndNotifyMainTaskProgress } from "@domains/events/services/eventMainTasks.service";
import { refreshEventResultScale } from "@domains/evaluations/services/consolidation.service";
import { assertEvaluatorsCanGrade, type GradeCheckEventLike } from "../helpers/evaluatorGrade.helper";
import * as projectRepo from "@domains/projects/repositories/project.repository";
import * as formRepo from "@domains/forms/repositories/form.repository";
import { assertNoConflictOfInterest, fmt, notifyFormAssignmentChange, resolveEvaluatorSnapshots } from "./formAssignment.shared";

type CreateOpts = {
  eventId: string;
  projectId: string;
  formId: string;
  gradedEvaluators: { userId: string; scheduledAt?: string | null; consolidationWeight?: number | null }[];
  accessMode: "restricted" | "open";
  openEvaluatorsLimit?: number;
  restrictedToSessionPeriod: boolean;
  relativeWeight?: number | null;
  eventMembers: EventMember[];
  /** Evento carregado (`req.event`) — habilita a checagem de `canGrade` dos avaliadores designados. */
  event?: GradeCheckEventLike | null;
  createdBy?: string | null;
};

export const createFormAssignmentService = async (opts: CreateOpts): Promise<FormAssignment> => {
  const { eventId, projectId, formId, accessMode, openEvaluatorsLimit, restrictedToSessionPeriod, relativeWeight, eventMembers, createdBy } = opts;

  const [form, project] = await Promise.all([
    formRepo.findFormByIdLean(formId),
    projectRepo.findActiveProjectLean(projectId),
  ]);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  if (form.type !== "event" || String(form.eventId) !== eventId) {
    throw new BadRequestError("Formulário não pertence a este evento.");
  }
  if (!project) throw new NotFoundError("Projeto não encontrado.");
  if (String(project.eventId) !== eventId) {
    throw new BadRequestError("Projeto não pertence a este evento.");
  }
  if (project.isPublished) {
    throw new ConflictError("Projeto publicado não aceita novo vínculo de formulário — despublique primeiro.");
  }

  const gradedEvaluators = resolveEvaluatorSnapshots(eventMembers, opts.gradedEvaluators);
  assertEvaluatorsCanGrade(opts.event, opts.gradedEvaluators.map((e) => e.userId));
  await assertNoConflictOfInterest(project, gradedEvaluators);
  const createdByOid = await resolveUserObjectId(createdBy);

  let created;
  try {
    created = await FormAssignmentRepository.create({
      formId: new Types.ObjectId(formId),
      projectId: new Types.ObjectId(projectId),
      eventId: new Types.ObjectId(eventId),
      gradedEvaluators,
      accessMode,
      ...(openEvaluatorsLimit !== undefined ? { openEvaluatorsLimit } : {}),
      restrictedToSessionPeriod,
      relativeWeight: relativeWeight ?? null,
      createdBy: createdByOid,
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      throw new ConflictError("Este formulário já está vinculado a este projeto.");
    }
    throw err;
  }

  // Sincroniza Project.formIds — o cliente nunca escreve isso diretamente.
  await projectRepo.addFormsToProject(projectId, [formId]);

  const assignmentOut = fmt<FormAssignment>(created);
  notifyFormAssignmentChange(
    assignmentOut,
    form.title,
    project.name,
    createdBy,
    "form_assignment_created",
    "form-assignment-created",
  );
  // evaluations (EventMainTask) pode ter virado true com esse vínculo.
  checkAndNotifyMainTaskProgress(eventId, createdBy);
  await refreshEventResultScale(eventId);
  return assignmentOut;
};

export interface BulkCreateFormAssignmentItem {
  projectId: string;
  formId: string;
  gradedEvaluators: { userId: string; scheduledAt?: string | null; consolidationWeight?: number | null }[];
  accessMode: "restricted" | "open";
  openEvaluatorsLimit?: number;
  restrictedToSessionPeriod: boolean;
  relativeWeight?: number | null;
}

export interface BulkCreateFormAssignmentsResult {
  createdCount: number;
  created: FormAssignment[];
  failed: { projectId: string; formId: string; reason: string }[];
}

/**
 * Criação em lote (par com bulkDeleteFormAssignmentsService acima) — usada
 * pelo floating panel "Adicionar Vinculação" da página /vinculos, que monta
 * N pares projeto×formulário de uma vez. 1 busca de projetos/forms
 * envolvidos (evita N+1), mas ainda 1 `create` por par (índice único
 * projectId+formId não permite inserção em lote com dedupe atômico) — cada
 * item ruim (projeto/form inexistente, projeto publicado, duplicado) vai pra
 * `failed` sem abortar o restante do lote, mesmo espírito do bulk-delete.
 */
export const bulkCreateFormAssignmentsService = async (
  items: BulkCreateFormAssignmentItem[],
  eventId: string,
  eventMembers: EventMember[],
  createdBy?: string | null,
  event?: GradeCheckEventLike | null,
): Promise<BulkCreateFormAssignmentsResult> => {
  const projectIds = Array.from(new Set(items.map((i) => i.projectId)));
  const formIds = Array.from(new Set(items.map((i) => i.formId)));

  const [projects, forms] = await Promise.all([
    projectRepo.findEventProjectsByIds(projectIds, eventId),
    formRepo.findEventFormsByIds(formIds, eventId),
  ]);
  const projectsById = new Map(projects.map((p) => [String(p._id), p]));
  const formsById = new Map(forms.map((f) => [String(f._id), f]));

  const createdByOid = await resolveUserObjectId(createdBy);

  const created: FormAssignment[] = [];
  const failed: { projectId: string; formId: string; reason: string }[] = [];

  for (const item of items) {
    const project = projectsById.get(item.projectId);
    const form = formsById.get(item.formId);

    if (!project) {
      failed.push({ projectId: item.projectId, formId: item.formId, reason: "Projeto não encontrado neste evento." });
      continue;
    }
    if (!form) {
      failed.push({ projectId: item.projectId, formId: item.formId, reason: "Formulário não encontrado neste evento." });
      continue;
    }
    if (project.isPublished) {
      failed.push({
        projectId: item.projectId,
        formId: item.formId,
        reason: "Projeto publicado não aceita novo vínculo — despublique primeiro.",
      });
      continue;
    }

    try {
      const gradedEvaluators = resolveEvaluatorSnapshots(eventMembers, item.gradedEvaluators);
      assertEvaluatorsCanGrade(event, item.gradedEvaluators.map((e) => e.userId));
      await assertNoConflictOfInterest(project, gradedEvaluators);
      const doc = await FormAssignmentRepository.create({
        formId: new Types.ObjectId(item.formId),
        projectId: new Types.ObjectId(item.projectId),
        eventId: new Types.ObjectId(eventId),
        gradedEvaluators,
        accessMode: item.accessMode,
        ...(item.openEvaluatorsLimit !== undefined ? { openEvaluatorsLimit: item.openEvaluatorsLimit } : {}),
        restrictedToSessionPeriod: item.restrictedToSessionPeriod,
        relativeWeight: item.relativeWeight ?? null,
        createdBy: createdByOid,
      });
      created.push(fmt<FormAssignment>(doc));
    } catch (err: any) {
      const reason =
        err?.code === 11000
          ? "Este formulário já está vinculado a este projeto."
          : userSafeMessage(err, "Erro ao criar vínculo.");
      failed.push({ projectId: item.projectId, formId: item.formId, reason });
    }
  }

  if (created.length > 0) {
    const formIdsByProject = new Map<string, Types.ObjectId[]>();
    for (const a of created) {
      if (!formIdsByProject.has(a.projectId)) formIdsByProject.set(a.projectId, []);
      formIdsByProject.get(a.projectId)!.push(new Types.ObjectId(a.formId));
    }
    await Promise.all(
      Array.from(formIdsByProject.entries()).map(([projectId, projectFormIds]) =>
        projectRepo.addFormsToProject(projectId, projectFormIds),
      ),
    );

    created.forEach((a) => {
      const form = formsById.get(a.formId);
      const project = projectsById.get(a.projectId);
      notifyFormAssignmentChange(
        a,
        form?.title ?? "",
        project?.name ?? "",
        createdBy,
        "form_assignment_created",
        "form-assignment-created",
      );
    });
    checkAndNotifyMainTaskProgress(eventId, createdBy);
    await refreshEventResultScale(eventId);
  }

  return { createdCount: created.length, created, failed };
};
