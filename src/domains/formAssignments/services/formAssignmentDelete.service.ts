import { Types } from "mongoose";
import { NotFoundError } from "@utils/errors";
import { FormAssignmentRepository } from "../repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { FormAssignment } from "@app-types/features/formAssignment/formAssignment.types";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { refreshEventResultScale } from "@domains/evaluations/services/consolidation.service";
import { EVALUATION_STARTED_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import * as projectRepo from "@domains/projects/repositories/project.repository";
import * as formRepo from "@domains/forms/repositories/form.repository";
import { assertAssignmentsHaveNoStartedEvaluations, assertProjectNotPublishedForAssignmentChange, fmt, notifyFormAssignmentChange, releaseEvaluationsOfRemovedAssignments } from "./formAssignment.shared";

export const deleteFormAssignmentService = async (
  id: string,
  eventId: string,
  deletedBy?: string | null,
): Promise<void> => {
  const existing = await FormAssignmentRepository.findById(id);
  if (!existing || String(existing.eventId) !== eventId) {
    throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento.");
  }
  await assertProjectNotPublishedForAssignmentChange(String(existing.projectId));
  await assertAssignmentsHaveNoStartedEvaluations([id]);

  const deleted = await FormAssignmentRepository.deleteById(id);
  if (!deleted) throw new NotFoundError("Vínculo formulário×projeto não encontrado.");
  await releaseEvaluationsOfRemovedAssignments([id]);

  // Rompe também a designação de sessão (ProjectSessionAssignment) deste
  // FormAssignment — sem isso ela ficaria órfã, apontando pra um vínculo
  // formulário×projeto que não existe mais.
  await ProjectSessionAssignmentRepository.deleteByFormAssignmentId(id);

  // Sincroniza Project.formIds — só existe 1 FormAssignment por par
  // form×projeto (índice único), então remover este é sempre seguro.
  await projectRepo.removeFormsFromProject(existing.projectId, [existing.formId]);

  const assignmentOut = fmt<FormAssignment>(deleted);
  const [form, project] = await Promise.all([
    formRepo.findFormByIdSelect(assignmentOut.formId, "title"),
    projectRepo.findProjectByIdSelect(assignmentOut.projectId, "name"),
  ]);
  notifyFormAssignmentChange(
    assignmentOut,
    form?.title ?? "",
    project?.name ?? "",
    deletedBy,
    "form_assignment_deleted",
    "form-assignment-deleted",
  );
  await refreshEventResultScale(eventId);
};

export interface BulkDeleteFormAssignmentsResult {
  deletedCount: number;
  deletedIds: string[];
  notFoundIds: string[];
  /**
   * Vínculos que o delete singular também recusaria — de projeto publicado (despublique primeiro) ou com avaliação
   * já iniciada/concluída (preserva o trabalho dos avaliadores); não são removidos.
   */
  blockedIds: string[];
}

/**
 * Desvinculação em lote — 1 `deleteMany` no lugar de N
 * `deleteOne`. Ids que não pertencem a este evento (ou já não existem mais,
 * ex: removidos por outra aba entre a seleção e o clique) só entram em
 * `notFoundIds`, sem abortar o restante do lote.
 */
export const bulkDeleteFormAssignmentsService = async (
  assignmentIds: string[],
  eventId: string,
  deletedBy?: string | null,
): Promise<BulkDeleteFormAssignmentsResult> => {
  const foundAll = await FormAssignmentRepository.findByIdsForEvent(assignmentIds, eventId);
  const foundAllIds = foundAll.map((a) => String(a._id));
  const notFoundIds = assignmentIds.filter((id) => !foundAllIds.includes(id));

  // Mesma trava do delete singular: vínculo de projeto publicado não sai (o bulk
  // não pode ser um atalho pra contornar). Os bloqueados não abortam o lote.
  const publishedProjectIds = await FormAssignmentRepository.findPublishedProjectIds(foundAll.map((a) => a.projectId));
  const withStartedEvaluations = await EvaluationsRepository.findFormAssignmentIdsWithStatuses(
    foundAll.map((a) => String(a._id)),
    EVALUATION_STARTED_STATUSES,
  );
  const isBlocked = (a: (typeof foundAll)[number]) =>
    publishedProjectIds.has(String(a.projectId)) || withStartedEvaluations.has(String(a._id));
  const found = foundAll.filter((a) => !isBlocked(a));
  const blockedIds = foundAll.filter(isBlocked).map((a) => String(a._id));
  const foundIds = found.map((a) => String(a._id));

  if (foundIds.length === 0) {
    return { deletedCount: 0, deletedIds: [], notFoundIds, blockedIds };
  }

  await FormAssignmentRepository.deleteManyByIds(foundIds);
  await releaseEvaluationsOfRemovedAssignments(foundIds);

  // Rompe as designações de sessão (ProjectSessionAssignment) dos
  // FormAssignments removidos — mesma razão do delete individual.
  await ProjectSessionAssignmentRepository.deleteByFormAssignmentIds(foundIds);

  // Sincroniza Project.formIds — agrupa por projeto pra 1 update por projeto
  // afetado em vez de 1 por assignment removido.
  const formIdsByProject = new Map<string, Types.ObjectId[]>();
  for (const a of found) {
    const projectId = String(a.projectId);
    if (!formIdsByProject.has(projectId)) formIdsByProject.set(projectId, []);
    formIdsByProject.get(projectId)!.push(a.formId);
  }
  await Promise.all(
    Array.from(formIdsByProject.entries()).map(([projectId, formIds]) =>
      projectRepo.removeFormsFromProject(projectId, formIds),
    ),
  );

  const bulkFormIds = Array.from(new Set(found.map((a) => String(a.formId))));
  const bulkProjectIds = Array.from(new Set(found.map((a) => String(a.projectId))));
  const [bulkForms, bulkProjects] = await Promise.all([
    formRepo.findFormsByIdsSelect(bulkFormIds, "title"),
    projectRepo.findProjectsByIdsSelect(bulkProjectIds, "name"),
  ]);
  const bulkFormTitleById = new Map(bulkForms.map((f) => [String(f._id), f.title]));
  const bulkProjectNameById = new Map(bulkProjects.map((p) => [String(p._id), p.name]));

  found.forEach((a) => {
    const assignmentOut = fmt<FormAssignment>(a);
    notifyFormAssignmentChange(
      assignmentOut,
      bulkFormTitleById.get(String(a.formId)) ?? "",
      bulkProjectNameById.get(String(a.projectId)) ?? "",
      deletedBy,
      "form_assignment_deleted",
      "form-assignment-deleted",
    );
  });

  await refreshEventResultScale(eventId);
  return { deletedCount: foundIds.length, deletedIds: foundIds, notFoundIds, blockedIds };
};

/**
 * Cascade usado quando o PROJETO (não o vínculo) está sendo excluído —
 * chamado por `deleteProjectService`. Rompe todos os FormAssignments do
 * projeto e as designações de sessão (ProjectSessionAssignment)
 * correspondentes, sem a guarda de "projeto publicado" (a exclusão do
 * projeto já é a decisão) e sem activity/socket por vínculo (a notificação
 * de exclusão do projeto já cobre o evento). Não sincroniza
 * `Project.formIds` — quem chama é responsável por isso (o projeto está
 * sendo removido/soft-deletado, ver `ProjectRepository.softDeleteById`).
 */
export const cascadeUnlinkFormAssignmentsByProject = async (projectId: string): Promise<void> => {
  const assignments = await FormAssignmentRepository.findByProject(projectId);
  if (assignments.length === 0) return;

  const ids = assignments.map((a) => String(a._id));
  await ProjectSessionAssignmentRepository.deleteByFormAssignmentIds(ids);
  await FormAssignmentRepository.deleteManyByIds(ids);
  await releaseEvaluationsOfRemovedAssignments(ids);
  for (const eventId of new Set(assignments.map((a) => String(a.eventId)))) await refreshEventResultScale(eventId);
};

/**
 * Cascade usado quando o FORM está sendo excluído — chamado por
 * `deleteFormService`. Mesma lógica de `cascadeUnlinkFormAssignmentsByProject`,
 * mas aqui os projetos continuam existindo, então `Project.formIds` precisa
 * ser sincronizado (agrupado por projeto, 1 update por projeto afetado).
 */
export const cascadeUnlinkFormAssignmentsByForm = async (formId: string): Promise<void> => {
  const assignments = await FormAssignmentRepository.findByForm(formId);
  if (assignments.length === 0) return;

  const ids = assignments.map((a) => String(a._id));
  await ProjectSessionAssignmentRepository.deleteByFormAssignmentIds(ids);
  await FormAssignmentRepository.deleteManyByIds(ids);
  await releaseEvaluationsOfRemovedAssignments(ids);

  const projectIds = assignments.map((a) => a.projectId);
  await projectRepo.removeFormFromProjects(projectIds, formId);
};
