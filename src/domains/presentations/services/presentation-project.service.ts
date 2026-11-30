import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import { PresentationProject } from "@app-types/features/presentation/presentation.types";
import { PresentationProjectRepository } from "../repositories/presentation-project.repository";
import { PresentationRepository } from "../repositories/presentation.repository";
import {
  CreatePresentationProjectInput,
  ImportPresentationProjectsInput,
  UpdatePresentationProjectInput,
} from "../dtos/presentation-project.dto";
import { ImportProjectsResult, runProjectImport } from "@domains/projects/helpers/importProjects.helper";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { FormRepository } from "@domains/forms/repositories/form.repository";
import { FormModel } from "@domains/forms/models/form.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import {
  hardDeleteFormService,
  duplicateFormService,
  publishFormService,
} from "@domains/forms/services/form.services";
import { PresentationModel } from "../models/presentation.model";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { applyGeneralCommentToCopies } from "../helpers/presentationSettings.helper";
import { applyPresentationGradesToCopies, gradeScaleOf } from "../helpers/presentationFormGrades.helper";
import { loadPresentationProjectStatusResolver } from "../helpers/presentationProjectStatus.helper";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { UserModel } from "@domains/users/models/user.model";
import {
  EVALUATOR_IDENTITY_FIELDS,
  evaluatorKeyOf,
  externalEvaluatorNameOf,
  isExternalEvaluation,
  memberEvaluatorIdOf,
} from "@domains/evaluations/utils/evaluatorIdentity.helper";
import {
  computeFormContentHash,
  isOriginAvailable,
  isPresentationCopyOutdated,
  type FormOriginState,
} from "../helpers/presentationFormSync.helper";
import type { IPresentation, IPresentationFormEvaluators } from "@app-types/models/presentation.model.types";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { countFormFields } from "@domains/forms/helpers/mapFormSortToDatabase";
import { canEditForm } from "@domains/forms/helpers/canEditForm.helper";

const fmt = <T = PresentationProject>(doc: unknown): T =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

/** Mudanças de estrutura (projetos e vínculos de form) só em rascunho — depois de iniciar, as avaliações já apontam para eles. */
async function assertDraftManager(uid: string, presentationId: string) {
  const access = await loadPresentationForActor(uid, presentationId, "manage");
  if (access.doc.status !== "draft") {
    throw new ConflictError("Projetos e formulários só podem ser alterados antes de iniciar a apresentação.");
  }
  return access;
}

const ORIGIN_CONTENT_FIELDS = "title description header sections scoring settings.evaluation status isDeleted updatedAt";

type Viewer = { uid: string; userId: string };

/** Cópias da apresentação com a origem de cada uma, se ficaram para trás da biblioteca e se o `viewer` edita a origem. */
async function loadCopiesState(copyIds: string[], viewer: Viewer) {
  const copies = copyIds.length
    ? await FormModel.find({ _id: { $in: copyIds }, isDeleted: false })
        .select("title description theme formSnapshot sections originFormId originContentHash createdAt")
        .lean()
        .exec()
    : [];
  const originIds = [...new Set(copies.map((c) => c.originFormId).filter(Boolean).map(String))];
  const origins = originIds.length
    ? await FormModel.find({ _id: { $in: originIds } }).select(`${ORIGIN_CONTENT_FIELDS} ownerId type eventId`).lean().exec()
    : [];
  const originById = new Map(origins.map((o) => [String(o._id), o]));
  const editable = await Promise.all(origins.map((o) => (o.isDeleted ? false : canEditForm(o, viewer))));
  const canEditById = new Map(origins.map((o, i) => [String(o._id), editable[i]]));
  return new Map(
    copies.map((copy) => {
      const origin = copy.originFormId ? originById.get(String(copy.originFormId)) : undefined;
      const originState = origin as unknown as FormOriginState | undefined;
      return [
        String(copy._id),
        {
          title: copy.title,
          description: (copy as { description?: string | null }).description || null,
          themeColor: (copy as { theme?: { color?: string } }).theme?.color ?? null,
          formSnapshotUrl: withFormSnapshotUrl(copy as Parameters<typeof withFormSnapshotUrl>[0]).formSnapshotUrl,
          questionCount: countFormFields(copy as never),
          originFormId: copy.originFormId ? String(copy.originFormId) : null,
          origin,
          canEditOrigin: copy.originFormId ? canEditById.get(String(copy.originFormId)) ?? false : false,
          originAvailable: isOriginAvailable(originState),
          outdated: isPresentationCopyOutdated(copy, originState),
        },
      ];
    }),
  );
}

/** Quem tem avaliação em cada par projeto×form (membro, convidado ou externo) — inclui quem não foi designado. */
async function loadFormEvaluationsByPair(presentationId: string) {
  const rows = await EvaluationModel.find({ presentationId, discarded: { $ne: true } })
    .select(`projectId formId status ${EVALUATOR_IDENTITY_FIELDS}`)
    .lean()
    .exec();
  const memberIds = [...new Set(rows.map(memberEvaluatorIdOf).filter((id): id is string => id !== null))];
  const users = memberIds.length ? await UserModel.find({ _id: { $in: memberIds } }).select("name avatar").lean().exec() : [];
  const userById = new Map(users.map((u) => [String(u._id), u as { name?: string; avatar?: string | null }]));
  const byPair = new Map<string, NonNullable<NonNullable<PresentationProject["forms"]>[number]["evaluations"]>>();
  for (const row of rows) {
    const key = `${String(row.projectId)}:${String(row.formId)}`;
    const user = row.evaluatorId ? userById.get(String(row.evaluatorId)) : undefined;
    const list = byPair.get(key) ?? [];
    list.push({
      evaluatorId: evaluatorKeyOf(row),
      name: externalEvaluatorNameOf(row) ?? user?.name ?? "Avaliador",
      avatar: user?.avatar ?? null,
      isExternal: isExternalEvaluation(row),
      status: row.status,
    });
    byPair.set(key, list);
  }
  return byPair;
}

/** Anexa `forms` (título, estado da cópia e o que o card de hover mostra) e o `status` derivado — o front não busca nada por item. */
async function withForms(
  presentationId: string,
  projects: Array<{ formIds?: unknown[] }>,
  viewer: Viewer,
): Promise<PresentationProject[]> {
  const ids = [...new Set(projects.flatMap((p) => (p.formIds ?? []).map(String)))];
  const [copies, statusOf, evaluationsOf] = await Promise.all([
    loadCopiesState(ids, viewer),
    loadPresentationProjectStatusResolver(presentationId),
    loadFormEvaluationsByPair(presentationId),
  ]);
  return projects.map((p) => {
    const project = fmt(p);
    const formIds = (p.formIds ?? []).map(String);
    const evaluatorsOf = new Map(
      ((p as { formEvaluators?: IPresentationFormEvaluators[] }).formEvaluators ?? []).map((entry) => [String(entry.formId), entry]),
    );
    return {
      ...project,
      formIds,
      disciplineIds: ((p as { disciplineIds?: unknown[] }).disciplineIds ?? []).map(String),
      forms: formIds.map((id) => {
        const copy = copies.get(id);
        return {
          id,
          title: copy?.title ?? "Formulário removido",
          outdated: copy?.outdated ?? false,
          originAvailable: copy?.originAvailable ?? false,
          originFormId: copy?.originFormId ?? null,
          canEditOrigin: copy?.canEditOrigin ?? false,
          description: copy?.description ?? null,
          themeColor: copy?.themeColor ?? null,
          formSnapshotUrl: copy?.formSnapshotUrl ?? null,
          questionCount: copy?.questionCount ?? 0,
          // Sem entrada = vínculo aberto (qualquer participante pode pegar).
          evaluatorIds: (evaluatorsOf.get(id)?.evaluatorIds ?? []).map(String),
          claimed: !!evaluatorsOf.get(id)?.claimed,
          evaluations: evaluationsOf.get(`${project.id}:${id}`) ?? [],
        };
      }),
      status: statusOf(project.id),
    };
  });
}

/** Só disciplinas desta apresentação (Discipline.presentationId) podem ser vinculadas aos projetos dela. */
async function resolvePresentationDisciplineIds(presentationId: string, ids: string[]): Promise<Types.ObjectId[]> {
  const unique = [...new Set(ids)];
  if (unique.some((id) => !Types.ObjectId.isValid(id))) throw new BadRequestError("disciplineIds inválido.");
  const found = unique.length
    ? await DisciplineModel.countDocuments({ _id: { $in: unique }, presentationId, isDeleted: false }).exec()
    : 0;
  if (found !== unique.length) throw new BadRequestError("Disciplina não encontrada nesta apresentação.");
  return unique.map((id) => new Types.ObjectId(id));
}

async function findProjectInPresentation(presentationId: string, projectId: string) {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");
  const project = await PresentationProjectRepository.findById(projectId);
  if (!project || project.presentationId?.toString() !== presentationId) {
    throw new NotFoundError("Projeto não encontrado.");
  }
  return project;
}

/**
 * Apaga as cópias de form que nenhum projeto da apresentação usa mais.
 * Cada form da biblioteca vira UMA cópia por apresentação, compartilhada entre os projetos.
 */
async function releaseUnusedFormCopies(uid: string, presentationId: string, formIds: string[]) {
  if (formIds.length === 0) return;
  const projects = await PresentationProjectRepository.findAllByPresentation(presentationId);
  const stillUsed = new Set(projects.flatMap((p) => (p.formIds ?? []).map(String)));
  await Promise.all(
    formIds
      .filter((id) => !stillUsed.has(id))
      .map((id) => hardDeleteFormService(id, uid, { skipActivity: true })),
  );
}

export const createPresentationProjectService = async (
  uid: string,
  presentationId: string,
  dto: CreatePresentationProjectInput,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("presentationId inválido.");

  const { userId } = await assertDraftManager(uid, presentationId);

  const created = await PresentationProjectRepository.create({
    presentationId: new Types.ObjectId(presentationId),
    name: dto.name,
    description: dto.description ?? null,
    image: dto.image ?? null,
    groupMembers: (dto.groupMembers ?? []) as any,
    formIds: [],
    disciplineIds: await resolvePresentationDisciplineIds(presentationId, dto.disciplineIds ?? []),
    totalGrade: null,
  } as any);

  await PresentationRepository.addProject(presentationId, created._id as Types.ObjectId);

  return (await withForms(presentationId, [created.toObject()], { uid, userId }))[0];
};

/** Importação CSV — mesma regra do create (só gestão, só rascunho); ver runProjectImport. */
export const importPresentationProjectsService = async (
  uid: string,
  presentationId: string,
  items: ImportPresentationProjectsInput["items"],
): Promise<ImportProjectsResult> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("presentationId inválido.");
  await assertDraftManager(uid, presentationId);

  const existing = await PresentationProjectModel.find({ presentationId }).select("name").lean();
  return runProjectImport({
    items,
    existingNames: existing.map((p) => p.name),
    owner: { presentationId },
    createdBy: uid,
    create: async (item, disciplineIds) => {
      const created = await PresentationProjectRepository.create({
        presentationId: new Types.ObjectId(presentationId),
        name: item.name,
        description: item.description ?? null,
        image: null,
        groupMembers: (item.groupMembers ?? []) as any,
        formIds: [],
        disciplineIds: disciplineIds.map((id) => new Types.ObjectId(id)),
        totalGrade: null,
      } as any);
      await PresentationRepository.addProject(presentationId, created._id as Types.ObjectId);
      return { id: String(created._id), name: created.name };
    },
  });
};

export const getPresentationProjectByIdService = async (
  uid: string,
  presentationId: string,
  projectId: string,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");

  const { userId } = await loadPresentationForActor(uid, presentationId, "view");

  const project = await PresentationProjectRepository.findById(projectId);
  if (!project || project.presentationId?.toString() !== presentationId) {
    throw new NotFoundError("Projeto não encontrado.");
  }
  return (await withForms(presentationId, [project], { uid, userId }))[0];
};

export const listPresentationProjectsService = async (
  uid: string,
  presentationId: string,
  opts: { page?: number; limit?: number },
): Promise<{
  items: PresentationProject[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("presentationId inválido.");

  const { userId } = await loadPresentationForActor(uid, presentationId, "view");

  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 20);
  const result = await PresentationProjectRepository.findPaged({ presentationId, page, limit });
  return { ...result, items: await withForms(presentationId, result.items, { uid, userId }) };
};

export const updatePresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  dto: UpdatePresentationProjectInput,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");

  const { doc: presentation, userId } = await loadPresentationForActor(uid, presentationId, "manage");
  if (presentation.status === "finished") throw new ConflictError("Apresentação encerrada não pode ser editada.");

  const existing = await PresentationProjectRepository.findById(projectId);
  if (!existing || existing.presentationId?.toString() !== presentationId) {
    throw new NotFoundError("Projeto não encontrado.");
  }

  const { disciplineIds, ...rest } = dto;
  const update = disciplineIds
    ? { ...rest, disciplineIds: await resolvePresentationDisciplineIds(presentationId, disciplineIds) }
    : rest;
  const updated = await PresentationProjectRepository.updateById(projectId, update as any);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  return (await withForms(presentationId, [updated], { uid, userId }))[0];
};

export const deletePresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
): Promise<void> => {
  await assertDraftManager(uid, presentationId);
  const existing = await findProjectInPresentation(presentationId, projectId);

  await PresentationProjectRepository.delete(projectId);
  await PresentationRepository.removeProject(presentationId, projectId);
  await releaseUnusedFormCopies(uid, presentationId, (existing.formIds ?? []).map(String));
};

// ============================================================
// VÍNCULO FORM × PROJETO
// ============================================================

/**
 * Cria a cópia (type "presentation", publicada) de um form da biblioteca e aplica o que a apresentação impõe às cópias
 * (comentário geral, escala de nota). Guarda o hash do conteúdo da origem para saber depois se ficou desatualizada.
 */
async function createPresentationCopy(
  uid: string,
  presentation: Pick<IPresentation, "settings">,
  source: { _id: unknown; title: string },
): Promise<string> {
  const sourceId = String(source._id);
  const copy = await duplicateFormService(sourceId, { type: "presentation" }, source.title, uid, { skipActivity: true });
  await publishFormService(copy.id, uid, { skipActivity: true });
  const origin = await FormModel.findById(sourceId).select(ORIGIN_CONTENT_FIELDS).lean().exec();
  if (origin) await FormModel.updateOne({ _id: copy.id }, { $set: { originContentHash: computeFormContentHash(origin as never) } }).exec();

  const generalComment = presentation.settings?.forms?.allowGeneralComment;
  if (generalComment !== undefined && generalComment !== null) await applyGeneralCommentToCopies([copy.id], generalComment);
  const scale = gradeScaleOf(presentation.settings);
  if (scale.syncFormGrades) await applyPresentationGradesToCopies([copy.id], scale);
  return copy.id;
}

/** Origem de uma cópia NOVA: form da biblioteca (type "single") que o usuário edita, publicado. */
async function loadLinkableSource(viewer: Viewer, sourceFormId: string) {
  const source = await FormRepository.findByIdLean(sourceFormId);
  if (!source || source.isDeleted) throw new NotFoundError("Formulário não encontrado.");
  if (source.type !== "single" || !(await canEditForm(source, viewer))) {
    throw new ForbiddenError("Só é possível vincular formulários da sua biblioteca.");
  }
  if (source.status !== "published") {
    throw new BadRequestError("Publique o formulário na biblioteca antes de vinculá-lo.");
  }
  return source;
}

const assertSourceFormId = (sourceFormId: string) => {
  if (!Types.ObjectId.isValid(sourceFormId)) throw new BadRequestError("formId inválido.");
  return new Types.ObjectId(sourceFormId);
};

const hasForm = (project: { formIds?: unknown[] }, formId: string) =>
  (project.formIds ?? []).some((id) => String(id) === formId);

/** A cópia desse form que a apresentação já usa (uma por apresentação, compartilhada entre os projetos). */
async function findExistingCopyId(projects: Array<{ formIds?: unknown[] }>, sourceId: unknown): Promise<string | null> {
  const ids = projects.flatMap((p) => p.formIds ?? []);
  if (!ids.length) return null;
  const copy = await FormModel.findOne({ _id: { $in: ids }, originFormId: sourceId, isDeleted: false })
    .select("_id")
    .lean()
    .exec();
  return copy ? String(copy._id) : null;
}

async function createLinkedCopy(
  uid: string,
  presentationId: string,
  presentation: Pick<IPresentation, "settings">,
  source: { _id: unknown; title: string },
): Promise<string> {
  const copyId = await createPresentationCopy(uid, presentation, source);
  // Form novo: os pesos (que não o conhecem) voltam à média simples.
  if (presentation.settings?.grading?.formWeights) {
    await PresentationModel.updateOne({ _id: presentationId }, { $set: { "settings.grading.formWeights": null } }).exec();
  }
  return copyId;
}

/**
 * Vincula um form da biblioteca do autor (type "single", publicado) ao projeto.
 * O projeto recebe uma CÓPIA (type "presentation", publicada) — editar o original
 * depois não muda as avaliações. Se outro projeto da apresentação já usa a cópia
 * desse mesmo form, ela é reaproveitada (resultados comparáveis entre projetos) — sem
 * olhar a origem: cópia e origem são independentes (origem despublicada não trava).
 */
export const linkFormToPresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  sourceFormId: string,
): Promise<PresentationProject> => {
  const sourceId = assertSourceFormId(sourceFormId);
  const { userId, doc: presentation } = await assertDraftManager(uid, presentationId);
  const viewer = { uid, userId };
  const project = await findProjectInPresentation(presentationId, projectId);
  const projects = await PresentationProjectRepository.findAllByPresentation(presentationId);
  const existingCopyId = await findExistingCopyId(projects, sourceId);

  if (existingCopyId && hasForm(project, existingCopyId)) {
    throw new ConflictError("Este formulário já está vinculado ao projeto.");
  }

  const copyId =
    existingCopyId ??
    (await createLinkedCopy(uid, presentationId, presentation, await loadLinkableSource(viewer, sourceFormId)));
  const updated = await PresentationProjectRepository.addFormId(projectId, copyId);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  return (await withForms(presentationId, [updated], viewer))[0];
};

/**
 * Vincula um form da biblioteca a vários projetos de uma vez (`projectIds` ausente = todos). Uma cópia só e um
 * `updateMany` — escala com o número de projetos. Quem já tinha o form entra em `alreadyLinked`, sem erro.
 */
export const linkFormToPresentationProjectsService = async (
  uid: string,
  presentationId: string,
  sourceFormId: string,
  projectIds?: string[],
): Promise<{ linked: number; alreadyLinked: number }> => {
  const sourceId = assertSourceFormId(sourceFormId);
  const { userId, doc: presentation } = await assertDraftManager(uid, presentationId);
  const projects = await PresentationProjectRepository.findAllByPresentation(presentationId);

  const requested = projectIds?.length ? new Set(projectIds) : null;
  const targets = requested ? projects.filter((p) => requested.has(String(p._id))) : projects;
  if (requested && targets.length !== requested.size) {
    throw new BadRequestError("Algum projeto não pertence a esta apresentação.");
  }
  if (!targets.length) throw new BadRequestError("Nenhum projeto para vincular.");

  // Cópia já existente é reaproveitada sem olhar a origem; só a cópia nova exige origem publicada e editável.
  const existingCopyId = await findExistingCopyId(projects, sourceId);
  const pending = existingCopyId ? targets.filter((p) => !hasForm(p, existingCopyId)) : targets;
  if (!pending.length) return { linked: 0, alreadyLinked: targets.length };

  const copyId =
    existingCopyId ??
    (await createLinkedCopy(uid, presentationId, presentation, await loadLinkableSource({ uid, userId }, sourceFormId)));
  await PresentationProjectModel.updateMany(
    { _id: { $in: pending.map((p) => p._id) } },
    { $addToSet: { formIds: new Types.ObjectId(copyId) } },
  ).exec();
  return { linked: pending.length, alreadyLinked: targets.length - pending.length };
};

export const unlinkFormFromPresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  formId: string,
): Promise<PresentationProject> => {
  const { userId } = await assertDraftManager(uid, presentationId);
  const project = await findProjectInPresentation(presentationId, projectId);
  if (!(project.formIds ?? []).some((id) => String(id) === formId)) {
    throw new NotFoundError("Formulário não vinculado a este projeto.");
  }

  const updated = await PresentationProjectRepository.pullFormId(projectId, formId);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  await releaseUnusedFormCopies(uid, presentationId, [formId]);
  return (await withForms(presentationId, [updated], { uid, userId }))[0];
};

// ============================================================
// ATUALIZAR FORMS (cópia atrás da biblioteca)
// ============================================================

export type PresentationFormSyncSkipReason = "not_linked" | "up_to_date" | "origin_unavailable" | "no_edit_permission";

export interface PresentationFormSyncResult {
  updated: Array<{ from: string; to: string }>;
  skipped: Array<{ formId: string; reason: PresentationFormSyncSkipReason }>;
}

/**
 * Traz as cópias desatualizadas para a versão atual da biblioteca — só em rascunho (ainda não há avaliações). A cópia é
 * TROCADA: nasce uma nova da origem, todos os projetos que usavam a antiga passam para ela (vale para a apresentação
 * inteira, as notas continuam comparáveis), o peso dela é mantido e a antiga é apagada. `copyIds` vazio = todas.
 */
export const syncPresentationFormsService = async (
  uid: string,
  presentationId: string,
  copyIds?: string[],
): Promise<PresentationFormSyncResult> => {
  const { userId, doc: presentation } = await assertDraftManager(uid, presentationId);
  const projects = await PresentationProjectRepository.findAllByPresentation(presentationId);
  const linked = [...new Set(projects.flatMap((p) => (p.formIds ?? []).map(String)))];
  const states = await loadCopiesState(linked, { uid, userId });
  const requested = copyIds?.length ? [...new Set(copyIds)] : linked;

  const result: PresentationFormSyncResult = { updated: [], skipped: [] };
  const presentationOid = new Types.ObjectId(presentationId);

  for (const formId of requested) {
    const state = linked.includes(formId) ? states.get(formId) : undefined;
    const skip = (reason: PresentationFormSyncSkipReason) => result.skipped.push({ formId, reason });
    if (!state) { skip("not_linked"); continue; }
    if (!state.originAvailable || !state.origin) { skip("origin_unavailable"); continue; }
    if (!state.outdated) { skip("up_to_date"); continue; }
    if (!state.canEditOrigin) { skip("no_edit_permission"); continue; }

    const newId = await createPresentationCopy(uid, presentation, state.origin);
    const fromOid = new Types.ObjectId(formId);
    const toOid = new Types.ObjectId(newId);
    await PresentationProjectModel.updateMany(
      { presentationId: presentationOid, formIds: fromOid },
      { $set: { "formIds.$": toOid } },
    ).exec();
    await PresentationProjectModel.updateMany(
      { presentationId: presentationOid, "formEvaluators.formId": fromOid },
      { $set: { "formEvaluators.$[e].formId": toOid } },
      { arrayFilters: [{ "e.formId": fromOid }] },
    ).exec();
    await PresentationModel.updateOne(
      { _id: presentationOid, "settings.grading.formWeights.formId": fromOid },
      { $set: { "settings.grading.formWeights.$[w].formId": toOid } },
      { arrayFilters: [{ "w.formId": fromOid }] },
    ).exec();
    await hardDeleteFormService(formId, uid, { skipActivity: true });
    result.updated.push({ from: formId, to: newId });
  }
  return result;
};

export const PresentationProjectService = {
  createPresentationProjectService,
  getPresentationProjectByIdService,
  listPresentationProjectsService,
  updatePresentationProjectService,
  deletePresentationProjectService,
  linkFormToPresentationProjectService,
  linkFormToPresentationProjectsService,
  unlinkFormFromPresentationProjectService,
  syncPresentationFormsService,
};
