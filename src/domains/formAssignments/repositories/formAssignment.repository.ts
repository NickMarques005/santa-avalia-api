import { FormAssignmentModel } from "../models/formAssignment.model";
import { IFormAssignedEvaluator, IFormAssignment } from "@domains/formAssignments/models/formAssignment.model.types";
import type { FormLinkedProjectSummary } from "@app-types/features/form/form.types";
import { PipelineStage, Types } from "mongoose";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import ProjectSessionAssignmentModel from "@domains/eventSessions/models/projectSessionAssignment.model";

export const createFormAssignment = async (
  payload: Partial<IFormAssignment> & { createdBy?: Types.ObjectId | null },
) => FormAssignmentModel.create(payload);

export const findFormAssignmentById = (id: string) => FormAssignmentModel.findById(id);

export const findFormAssignmentsByProject = (projectId: string) =>
  FormAssignmentModel.find({ projectId }).sort({ createdAt: 1 }).lean();

export const findFormAssignmentsByForm = (formId: string) =>
  FormAssignmentModel.find({ formId }).sort({ createdAt: 1 }).lean();

/** Só a flag `restrictedToSessionPeriod` de vários vínculos (qualquer evento) — disponibilidade derivada das avaliações (2.D). */
export const findRestrictionByFormAssignmentIds = (ids: string[]) =>
  FormAssignmentModel.find({ _id: { $in: ids } }).select("restrictedToSessionPeriod").lean();

/** Docs crus (não denormalizados) de todos os vínculos do evento — usado pelo bulk-create de Evaluation. */
export const findFormAssignmentsRawByEvent = (eventId: string) =>
  FormAssignmentModel.find({ eventId }).lean();

/**
 * Join em lote FormAssignment -> Project por formId — usado pra enriquecer
 * listagens de form (ver enrichWithProjects em form.services.ts) sem N+1:
 * 1 aggregate cobre todos os forms da página em vez de 1 query por form.
 */
export const findProjectsByFormIds = async (
  formIds: string[],
): Promise<Map<string, FormLinkedProjectSummary[]>> => {
  const map = new Map<string, FormLinkedProjectSummary[]>();
  if (formIds.length === 0) return map;

  const rows = await FormAssignmentModel.aggregate([
    { $match: { formId: { $in: formIds.map((id) => new Types.ObjectId(id)) } } },
    { $lookup: { from: ProjectModel.collection.name, localField: "projectId", foreignField: "_id", as: "project" } },
    { $unwind: "$project" },
    {
      $group: {
        _id: "$formId",
        projects: {
          $push: {
            id: { $toString: "$project._id" },
            name: "$project.name",
            avatarUrl: { $ifNull: ["$project.image.url", null] },
            isPublished: { $ifNull: ["$project.isPublished", false] },
          },
        },
      },
    },
  ]);

  for (const row of rows) {
    map.set(String(row._id), row.projects as FormLinkedProjectSummary[]);
  }
  return map;
};

/** IDs (string) de projetos do evento que já têm ao menos 1 FormAssignment. */
export const findProjectIdsWithAssignmentByEvent = async (eventId: string): Promise<string[]> => {
  const ids = await FormAssignmentModel.distinct("projectId", { eventId });
  return ids.map((id) => String(id));
};

/** IDs (string) dos forms do evento vinculados a ao menos 1 projeto — base do "Em atenção" de forms. */
export const findFormIdsWithAssignmentByEvent = async (eventId: string): Promise<string[]> => {
  const ids = await FormAssignmentModel.distinct("formId", { eventId });
  return ids.map((id) => String(id));
};

export interface ProjectAssignmentIssues {
  unpublishedForms: number;
  restrictedWithoutEvaluators: number;
}

/**
 * Pendências dos vínculos de cada projeto do evento numa agregação só: forms vinculados em rascunho e
 * vínculos restritos sem avaliador. Projeto ausente do Map = sem nenhum vínculo. Base do "Em atenção".
 */
export const findAssignmentIssuesByEvent = async (
  eventId: string,
): Promise<Map<string, ProjectAssignmentIssues>> => {
  const rows = await FormAssignmentModel.aggregate<{ _id: Types.ObjectId } & ProjectAssignmentIssues>([
    { $match: { eventId: new Types.ObjectId(eventId) } },
    {
      $lookup: {
        from: FormModel.collection.name,
        localField: "formId",
        foreignField: "_id",
        pipeline: [{ $project: { status: 1 } }],
        as: "form",
      },
    },
    {
      $group: {
        _id: "$projectId",
        // Só rascunho é "ainda não publicado": encerrado (`closed`) já foi publicado e terminou o ciclo.
        unpublishedForms: {
          $sum: { $cond: [{ $eq: [{ $arrayElemAt: ["$form.status", 0] }, "draft"] }, 1, 0] },
        },
        // accessMode ausente (docs antigos) = default "restricted"
        restrictedWithoutEvaluators: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $ne: ["$accessMode", "open"] },
                  { $eq: [{ $size: { $ifNull: ["$gradedEvaluators", []] } }, 0] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);
  return new Map(
    rows.map(({ _id, unpublishedForms, restrictedWithoutEvaluators }) => [
      String(_id),
      { unpublishedForms, restrictedWithoutEvaluators },
    ]),
  );
};

/**
 * IDs (string) de projetos do evento que têm ao menos 1 FormAssignment com
 * sessão designada (ProjectSessionAssignment) — é a base do "Agendado" de
 * Project. Usado pelo filtro/badge `isScheduled` em `listProjectsService`.
 */
export const isProjectScheduled = async (projectId: string): Promise<boolean> => {
  const rows = await FormAssignmentModel.aggregate([
    { $match: { projectId: new Types.ObjectId(projectId) } },
    {
      $lookup: {
        from: ProjectSessionAssignmentModel.collection.name,
        localField: "_id",
        foreignField: "formAssignmentId",
        as: "psa",
      },
    },
    { $match: { "psa.0": { $exists: true } } },
    { $limit: 1 },
  ]);
  return rows.length > 0;
};

export const findScheduledProjectIdsByEvent = async (eventId: string): Promise<string[]> => {
  const rows = await FormAssignmentModel.aggregate([
    { $match: { eventId: new Types.ObjectId(eventId) } },
    {
      $lookup: {
        from: ProjectSessionAssignmentModel.collection.name,
        localField: "_id",
        foreignField: "formAssignmentId",
        as: "psa",
      },
    },
    { $match: { "psa.0": { $exists: true } } },
    { $group: { _id: "$projectId" } },
  ]);
  return rows.map((row) => String(row._id));
};

/**
 * Projeto PUBLICADO (se houver) que ainda referencia este form — usado por
 * `unpublishFormService` (form.services.ts) pra bloquear despublicar um form
 * type "event" enquanto ele estiver vinculado a um projeto já publicado
 * (mesma regra que publishProjectService já impõe no sentido contrário).
 */
export const findPublishedProjectLinkedToForm = async (
  formId: string,
): Promise<{ id: string; name: string } | null> => {
  const assignments = await FormAssignmentModel.find({ formId }).select("projectId").lean();
  if (assignments.length === 0) return null;

  const projectIds = assignments.map((a) => a.projectId);
  const project = await ProjectModel.findOne({ _id: { $in: projectIds }, isPublished: true })
    .select("name")
    .lean();

  return project ? { id: String(project._id), name: project.name as string } : null;
};

/** Subconjunto de `projectIds` cujo projeto está publicado — versão em lote da checagem de `assertProjectNotPublishedForAssignmentChange`. */
export const findPublishedProjectIds = async (projectIds: Types.ObjectId[]): Promise<Set<string>> => {
  if (projectIds.length === 0) return new Set();
  const projects = await ProjectModel.find({ _id: { $in: projectIds }, isPublished: true }).select("_id").lean();
  return new Set(projects.map((p) => String(p._id)));
};

export const updateFormAssignmentById = (
  id: string,
  updates: Partial<IFormAssignment> & { updatedBy?: Types.ObjectId | null },
) => FormAssignmentModel.findByIdAndUpdate(id, { $set: updates }, { new: true });

export const deleteFormAssignmentById = (id: string) => FormAssignmentModel.findByIdAndDelete(id);

export const findFormAssignmentsByIdsForEvent = (ids: string[], eventId: string) =>
  FormAssignmentModel.find({ _id: { $in: ids }, eventId }).lean();

export const deleteFormAssignmentsByIds = (ids: string[]) =>
  FormAssignmentModel.deleteMany({ _id: { $in: ids } });

/** ids (string) dos vínculos do evento em que o usuário consta como avaliador — base da limpeza ao sair do evento. */
export const findFormAssignmentIdsByEvaluator = async (eventId: string, userId: string): Promise<string[]> => {
  const ids = await FormAssignmentModel.distinct("_id", {
    eventId: new Types.ObjectId(eventId),
    "gradedEvaluators.userId": new Types.ObjectId(userId),
  }).exec();
  return ids.map((id) => String(id));
};

/** Tira o usuário de `gradedEvaluators` dos vínculos dados (idempotente). Sem isso a materialização recriaria a avaliação dele. */
export const pullEvaluatorFromFormAssignments = async (assignmentIds: string[], userId: string): Promise<number> => {
  if (assignmentIds.length === 0) return 0;
  const result = await FormAssignmentModel.updateMany(
    { _id: { $in: assignmentIds.map((id) => new Types.ObjectId(id)) } },
    { $pull: { gradedEvaluators: { userId: new Types.ObjectId(userId) } } },
  ).exec();
  return result.modifiedCount;
};

/**
 * Acrescenta o avaliador a um vínculo ABERTO de forma atômica: só se ele ainda não consta e o teto não foi atingido.
 * `null` = nada mudou (já estava na lista, vínculo deixou de ser aberto ou lotou) — o chamador relê para dizer qual.
 */
export const pushEvaluatorIfRoom = (assignmentId: string, evaluator: IFormAssignedEvaluator, limit: number) =>
  FormAssignmentModel.findOneAndUpdate(
    {
      _id: assignmentId,
      accessMode: "open",
      openClosedAt: null, // vagas encerradas: fecha a corrida com o "Encerrar vagas"
      "gradedEvaluators.userId": { $ne: evaluator.userId },
      $expr: { $lt: [{ $size: "$gradedEvaluators" }, limit] },
    },
    { $push: { gradedEvaluators: evaluator } },
    { new: true },
  )
    .lean()
    .exec();

/** Encerra (`{ at, by }`) ou reabre (`null`) as vagas de vínculos abertos. */
export const setOpenClosed = (assignmentIds: string[], closed: { at: Date; by: unknown } | null) =>
  FormAssignmentModel.updateMany(
    { _id: { $in: assignmentIds }, accessMode: "open" },
    { $set: { openClosedAt: closed?.at ?? null, openClosedBy: closed?.by ?? null } },
  ).exec();

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface FindFormAssignmentsForEventOpts {
  eventId: string;
  search?: string;
  projectId?: string;
  sessionId?: string;
  unassignedOnly?: boolean;
  page: number;
  limit: number;
}

/**
 * Listagem event-wide denormalizada — junta FormAssignment + Form + Project + designação atual
 * (ProjectSessionAssignment) em 1 query, evitando N+1 no frontend.
 */
export const findFormAssignmentsForEventPaged = async (opts: FindFormAssignmentsForEventOpts) => {
  const { eventId, search, projectId, sessionId, unassignedOnly, page, limit } = opts;
  const skip = (page - 1) * limit;

  const matchStage: Record<string, unknown> = { eventId: new Types.ObjectId(eventId) };
  if (projectId) matchStage.projectId = new Types.ObjectId(projectId);

  const pipeline: PipelineStage[] = [
    { $match: matchStage },
    { $lookup: { from: FormModel.collection.name, localField: "formId", foreignField: "_id", as: "form" } },
    { $unwind: "$form" },
    { $lookup: { from: ProjectModel.collection.name, localField: "projectId", foreignField: "_id", as: "project" } },
    { $unwind: "$project" },
    {
      $lookup: {
        from: ProjectSessionAssignmentModel.collection.name,
        localField: "_id",
        foreignField: "formAssignmentId",
        as: "psa",
      },
    },
    { $unwind: { path: "$psa", preserveNullAndEmptyArrays: true } },
    { $addFields: { currentSessionId: { $ifNull: ["$psa.eventSessionId", null] } } },
  ];

  const postMatch: Record<string, unknown> = {};
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    postMatch.$or = [{ "form.title": regex }, { "project.name": regex }];
  }
  if (unassignedOnly) {
    postMatch.currentSessionId = null;
  } else if (sessionId) {
    postMatch.currentSessionId = new Types.ObjectId(sessionId);
  }
  if (Object.keys(postMatch).length) pipeline.push({ $match: postMatch });

  pipeline.push({
    $facet: {
      items: [
        { $sort: { createdAt: 1 } },
        { $skip: skip },
        { $limit: limit },
        {
          $project: {
            _id: 0,
            assignmentId: "$_id",
            formId: "$form._id",
            formTitle: "$form.title",
            formThemeColor: "$form.theme.color",
            formStatus: "$form.status",
            formSnapshotUrl: "$form.formSnapshot.url",
            accessMode: 1,
            openEvaluatorsLimit: 1,
            restrictedToSessionPeriod: 1,
            relativeWeight: 1,
            gradedEvaluators: 1,
            projectId: "$project._id",
            projectName: "$project.name",
            projectAvatarUrl: "$project.image.url",
            currentSessionId: 1,
          },
        },
      ],
      total: [{ $count: "count" }],
    },
  });

  const [result] = await FormAssignmentModel.aggregate(pipeline);
  const items = (result?.items ?? []) as Array<Record<string, unknown>>;
  const total = (result?.total?.[0]?.count as number) ?? 0;

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

/**
 * Versão de 1 item de `findFormAssignmentsForEventPaged` — mesmos $lookups
 * (Form/Project), sem paginação/facet, pra alimentar a página de detalhe de
 * vínculo (/projetos/vinculos/:id) com o mesmo shape denormalizado que a
 * listagem já usa (SessionFormAssignmentItem), sem duplicar a query de join.
 */
export const findFormAssignmentByIdDenormalized = async (
  id: string,
  eventId: string,
): Promise<Record<string, unknown> | null> => {
  if (!Types.ObjectId.isValid(id)) return null;

  const pipeline: PipelineStage[] = [
    { $match: { _id: new Types.ObjectId(id), eventId: new Types.ObjectId(eventId) } },
    { $lookup: { from: FormModel.collection.name, localField: "formId", foreignField: "_id", as: "form" } },
    { $unwind: "$form" },
    { $lookup: { from: ProjectModel.collection.name, localField: "projectId", foreignField: "_id", as: "project" } },
    { $unwind: "$project" },
    {
      $lookup: {
        from: ProjectSessionAssignmentModel.collection.name,
        localField: "_id",
        foreignField: "formAssignmentId",
        as: "psa",
      },
    },
    { $unwind: { path: "$psa", preserveNullAndEmptyArrays: true } },
    { $addFields: { currentSessionId: { $ifNull: ["$psa.eventSessionId", null] } } },
    {
      $project: {
        _id: 0,
        assignmentId: "$_id",
        formId: "$form._id",
        formTitle: "$form.title",
        formThemeColor: "$form.theme.color",
        formStatus: "$form.status",
        formSnapshotUrl: "$form.formSnapshot.url",
        accessMode: 1,
        openEvaluatorsLimit: 1,
        restrictedToSessionPeriod: 1,
        relativeWeight: 1,
        gradedEvaluators: 1,
        projectId: "$project._id",
        projectName: "$project.name",
        projectAvatarUrl: "$project.image.url",
        currentSessionId: 1,
      },
    },
  ];

  const [result] = await FormAssignmentModel.aggregate(pipeline);
  return result ?? null;
};

export const FormAssignmentRepository = {
  create: createFormAssignment,
  findById: findFormAssignmentById,
  findByProject: findFormAssignmentsByProject,
  findByForm: findFormAssignmentsByForm,
  findRawByEvent: findFormAssignmentsRawByEvent,
  findRestrictionByIds: findRestrictionByFormAssignmentIds,
  findProjectsByFormIds,
  findPublishedProjectLinkedToForm,
  findPublishedProjectIds,
  findProjectIdsWithAssignmentByEvent,
  findAssignmentIssuesByEvent,
  findFormIdsWithAssignmentByEvent,
  findScheduledProjectIdsByEvent,
  isProjectScheduled,
  findForEventPaged: findFormAssignmentsForEventPaged,
  findByIdDenormalized: findFormAssignmentByIdDenormalized,
  updateById: updateFormAssignmentById,
  deleteById: deleteFormAssignmentById,
  findByIdsForEvent: findFormAssignmentsByIdsForEvent,
  deleteManyByIds: deleteFormAssignmentsByIds,
  findIdsByEvaluator: findFormAssignmentIdsByEvaluator,
  pullEvaluator: pullEvaluatorFromFormAssignments,
  pushEvaluatorIfRoom,
  setOpenClosed,
};
