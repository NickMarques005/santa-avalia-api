import { Types } from "mongoose";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormModel } from "@domains/forms/models/form.model";
import { DisciplineModel } from "@domains/disciplines/models/discipline.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { TaskModel } from "@domains/tasks/models/task.model";
import { EventMembershipModel } from "../models/eventMembership.model";

/**
 * Leituras da aba "Geral" da edição do evento: contagens (total + criados na janela) por recurso, os projetos
 * enxutos pra distribuição e as tarefas pendentes mais urgentes. Só consulta — as regras (percentuais, status,
 * cobertura) vivem em `eventGeneral.helper.ts`. Os filtros de "o que conta" espelham o que as listagens de
 * Recursos mostram (soft-delete fora; arquivado fora quando o domínio tem esse conceito), pra o card e a lista
 * nunca divergirem.
 */

export interface CountWithWindow {
  total: number;
  added: number;
}

const countWithWindow = async (
  count: (extra: Record<string, unknown>) => Promise<number>,
  since: Date,
): Promise<CountWithWindow> => {
  const [total, added] = await Promise.all([count({}), count({ createdAt: { $gte: since } })]);
  return { total, added };
};

const PENDING_TASK_STATUSES = ["todo", "in_progress", "blocked"];

const projectScope = (eventId: string) => ({
  eventId: new Types.ObjectId(eventId),
  isDeleted: false,
  isArchived: { $ne: true },
});

const taskScope = (eventId: string) => ({
  eventId: new Types.ObjectId(eventId),
  scope: { $in: ["event", "project"] },
  isDeleted: false,
});

const pendingTaskScope = (eventId: string) => ({
  ...taskScope(eventId),
  status: { $in: PENDING_TASK_STATUSES },
});

export const countProjects = (eventId: string, since: Date) =>
  countWithWindow((extra) => ProjectModel.countDocuments({ ...projectScope(eventId), ...extra }).exec(), since);

export const countForms = (eventId: string, since: Date) =>
  countWithWindow(
    (extra) =>
      FormModel.countDocuments({
        eventId: new Types.ObjectId(eventId),
        isDeleted: false,
        status: { $ne: "archived" },
        ...extra,
      }).exec(),
    since,
  );

export const countDisciplines = (eventId: string, since: Date) =>
  countWithWindow(
    (extra) => DisciplineModel.countDocuments({ eventId, isDeleted: false, ...extra }).exec(),
    since,
  );

export const countEvaluations = (eventId: string, since: Date) =>
  countWithWindow(
    (extra) =>
      EvaluationModel.countDocuments({
        eventId: new Types.ObjectId(eventId),
        discarded: { $ne: true },
        ...extra,
      }).exec(),
    since,
  );

export const countTasks = (eventId: string, since: Date) =>
  countWithWindow((extra) => TaskModel.countDocuments({ ...taskScope(eventId), ...extra }).exec(), since);

/**
 * Entradas de membros na janela. O total vem do próprio evento (`memberIds` é a fonte da verdade); a coleção de
 * auditoria `Event_Membership` só diz QUANDO cada um entrou — e só dos que ainda são membros.
 */
export const countMembershipsJoinedSince = (eventId: string, memberIds: string[], since: Date) =>
  memberIds.length === 0
    ? Promise.resolve(0)
    : EventMembershipModel.countDocuments({
        eventId: new Types.ObjectId(eventId),
        userId: { $in: memberIds.map((id) => new Types.ObjectId(id)) },
        joinedAt: { $gte: since },
      }).exec();

/** Projetos pra distribuição: todos os não apagados/arquivados, inclusive rascunhos — só id e se está publicado. */
export const findProjectsForDistribution = (eventId: string) =>
  ProjectModel.find(projectScope(eventId)).select("isPublished").lean().exec();

export const countPendingTasks = (eventId: string) => TaskModel.countDocuments(pendingTaskScope(eventId)).exec();

export const countOverdueTasks = (eventId: string, now: Date) =>
  TaskModel.countDocuments({ ...pendingTaskScope(eventId), dueDate: { $lt: now } }).exec();

const TASK_ITEM_FIELDS = "title scope status dueDate checklist.done";

/**
 * As `limit` tarefas pendentes mais urgentes: primeiro as COM prazo (mais antigo → mais novo, então as atrasadas
 * abrem a lista) e, se ainda houver espaço, as sem prazo (a mais antiga esperando primeiro). Duas queries em vez
 * de um `$sort` único porque no MongoDB `null` ordena ANTES de qualquer data em ordem crescente.
 */
export const findMostUrgentPendingTasks = async (eventId: string, limit: number) => {
  const dated = await TaskModel.find({ ...pendingTaskScope(eventId), dueDate: { $ne: null } })
    .select(TASK_ITEM_FIELDS)
    .sort({ dueDate: 1, _id: 1 })
    .limit(limit)
    .lean()
    .exec();

  if (dated.length >= limit) return dated;

  const undated = await TaskModel.find({ ...pendingTaskScope(eventId), dueDate: null })
    .select(TASK_ITEM_FIELDS)
    .sort({ createdAt: 1, _id: 1 })
    .limit(limit - dated.length)
    .lean()
    .exec();

  return [...dated, ...undated];
};

export const EventGeneralRepository = {
  countProjects,
  countForms,
  countDisciplines,
  countEvaluations,
  countTasks,
  countMembershipsJoinedSince,
  findProjectsForDistribution,
  countPendingTasks,
  countOverdueTasks,
  findMostUrgentPendingTasks,
};
