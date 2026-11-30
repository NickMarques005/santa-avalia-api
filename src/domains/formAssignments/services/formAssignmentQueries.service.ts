import { Types } from "mongoose";
import { BadRequestError, NotFoundError } from "@utils/errors";
import { FormAssignmentRepository } from "../repositories/formAssignment.repository";
import { FormAssignment, SessionFormAssignmentItem } from "@app-types/features/formAssignment/formAssignment.types";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_STARTED_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { fmt } from "./formAssignment.shared";

export interface ListFormAssignmentsForEventOpts {
  eventId: string;
  search?: string;
  projectId?: string;
  sessionId?: string;
  unassignedOnly?: boolean;
  page: number;
  limit: number;
}

// Compartilhado entre a listagem event-wide e o detalhe de 1 vínculo — ambos
// vêm do mesmo shape de linha denormalizada (Form + Project via $lookup).
const mapSessionFormAssignmentRow = (row: Record<string, unknown>): SessionFormAssignmentItem => ({
  assignmentId: String(row.assignmentId),
  formId: String(row.formId),
  formTitle: row.formTitle as string,
  formThemeColor: row.formThemeColor as string | undefined,
  formStatus: row.formStatus as string | undefined,
  formSnapshotUrl: (row.formSnapshotUrl as string | null | undefined) ?? undefined,
  accessMode: row.accessMode as SessionFormAssignmentItem["accessMode"],
  openEvaluatorsLimit: (row.openEvaluatorsLimit as number | null | undefined) ?? null,
  restrictedToSessionPeriod: (row.restrictedToSessionPeriod as boolean | undefined) ?? true,
  relativeWeight: (row.relativeWeight as number | null | undefined) ?? null,
  gradedEvaluators: ((row.gradedEvaluators as any[]) ?? []).map((ge) => ({
    userId: String(ge.userId),
    name: ge.name as string,
    avatarUrl: (ge.avatarUrl as string | null | undefined) ?? undefined,
    role: ge.role as string,
    scheduledAt: ge.scheduledAt ? new Date(ge.scheduledAt).toISOString() : null,
    consolidationWeight: (ge.consolidationWeight as number | null | undefined) ?? null,
  })),
  projectId: String(row.projectId),
  projectName: row.projectName as string,
  projectAvatarUrl: row.projectAvatarUrl as string | undefined,
  currentSessionId: row.currentSessionId ? String(row.currentSessionId) : null,
});

/**
 * Listagem event-wide denormalizada — alimenta a sidebar de designação, os
 * banners de alerta e a checagem de conflito de drag da tela de Sessões
 *.
 */
export const listFormAssignmentsForEventService = async (opts: ListFormAssignmentsForEventOpts) => {
  if (!Types.ObjectId.isValid(opts.eventId)) throw new BadRequestError("eventId inválido.");
  const result = await FormAssignmentRepository.findForEventPaged(opts);
  const items = result.items.map(mapSessionFormAssignmentRow);
  return { ...result, items };
};

/**
 * Detalhe de 1 vínculo, já denormalizado (mesmo shape de
 * listFormAssignmentsForEventService) — alimenta a página dedicada
 * /projetos/vinculos/:id, que precisa do form/projeto completos numa
 * navegação direta (sem depender do item já estar em memória de uma
 * listagem anterior, como a sidebar antiga dependia).
 */
export const getFormAssignmentDetailService = async (
  id: string,
  eventId: string,
): Promise<SessionFormAssignmentItem> => {
  if (!Types.ObjectId.isValid(eventId)) throw new BadRequestError("eventId inválido.");
  const row = await FormAssignmentRepository.findByIdDenormalized(id, eventId);
  if (!row) throw new NotFoundError("Vínculo formulário×projeto não encontrado neste evento.");
  const item = mapSessionFormAssignmentRow(row);
  // Quem já iniciou/concluiu não pode sair do vínculo — o front desabilita o "remover" desses avaliadores.
  const startedEvaluatorIds = await EvaluationsRepository.findStartedEvaluatorIdsByFormAssignment(
    id,
    item.gradedEvaluators.map((e) => e.userId),
    EVALUATION_STARTED_STATUSES,
  );
  return { ...item, startedEvaluatorIds };
};

export const listFormAssignmentsByProjectService = async (projectId: string): Promise<FormAssignment[]> => {
  const items = await FormAssignmentRepository.findByProject(projectId);
  return items.map((i) => fmt<FormAssignment>(i));
};

export const listFormAssignmentsByFormService = async (formId: string): Promise<FormAssignment[]> => {
  const items = await FormAssignmentRepository.findByForm(formId);
  return items.map((i) => fmt<FormAssignment>(i));
};

export const getFormAssignmentByIdService = async (id: string): Promise<FormAssignment> => {
  const found = await FormAssignmentRepository.findById(id);
  if (!found) throw new NotFoundError("Vínculo formulário×projeto não encontrado.");
  return fmt(found);
};
