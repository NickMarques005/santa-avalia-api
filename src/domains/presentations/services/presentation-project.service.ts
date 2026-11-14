import { Types } from "mongoose";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import { PresentationProject } from "@app-types/features/presentation/presentation.types";
import { PresentationProjectRepository } from "../repositories/presentation-project.repository";
import { PresentationRepository } from "../repositories/presentation.repository";
import {
  CreatePresentationProjectInput,
  UpdatePresentationProjectInput,
} from "../dtos/presentation-project.dto";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { FormRepository } from "@domains/forms/repositories/form.repository";
import { FormModel } from "@domains/forms/models/form.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import {
  deleteFormService,
  duplicateFormService,
  publishFormService,
} from "@domains/forms/services/form.services";
import { PresentationModel } from "../models/presentation.model";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { applyGeneralCommentToCopies } from "../helpers/presentationSettings.helper";
import { applyPresentationGradesToCopies, gradeScaleOf } from "../helpers/presentationFormGrades.helper";
import { toPresentationTimerView } from "../helpers/presentationTimer.helper";
import { loadPresentationProjectStatusResolver } from "../helpers/presentationProjectStatus.helper";
import {
  computeFormContentHash,
  isOriginAvailable,
  isPresentationCopyOutdated,
  type FormOriginState,
} from "../helpers/presentationFormSync.helper";
import type { IPresentation } from "@app-types/models/presentation.model.types";
import type { IPresentationProjectTimer } from "@app-types/models/presentation.model.types";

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

/** Cópias da apresentação com a origem de cada uma e se ficaram para trás da biblioteca. */
async function loadCopiesState(copyIds: string[]) {
  const copies = copyIds.length
    ? await FormModel.find({ _id: { $in: copyIds }, isDeleted: false })
        .select("title originFormId originContentHash createdAt")
        .lean()
        .exec()
    : [];
  const originIds = [...new Set(copies.map((c) => c.originFormId).filter(Boolean).map(String))];
  const origins = originIds.length
    ? await FormModel.find({ _id: { $in: originIds } }).select(`${ORIGIN_CONTENT_FIELDS} ownerId`).lean().exec()
    : [];
  const originById = new Map(origins.map((o) => [String(o._id), o]));
  return new Map(
    copies.map((copy) => {
      const origin = copy.originFormId ? originById.get(String(copy.originFormId)) : undefined;
      const originState = origin as unknown as FormOriginState | undefined;
      return [
        String(copy._id),
        {
          title: copy.title,
          origin,
          originAvailable: isOriginAvailable(originState),
          outdated: isPresentationCopyOutdated(copy, originState),
        },
      ];
    }),
  );
}

/** Anexa `forms: [{ id, title, outdated, originAvailable }]` e o `status` derivado — o front não busca nada por item. */
async function withForms(presentationId: string, projects: Array<{ formIds?: unknown[] }>): Promise<PresentationProject[]> {
  const ids = [...new Set(projects.flatMap((p) => (p.formIds ?? []).map(String)))];
  const [copies, statusOf] = await Promise.all([loadCopiesState(ids), loadPresentationProjectStatusResolver(presentationId)]);
  return projects.map((p) => {
    const project = fmt(p);
    const formIds = (p.formIds ?? []).map(String);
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
        };
      }),
      status: statusOf(project.id),
      timer: toPresentationTimerView((p as { timer?: IPresentationProjectTimer | null }).timer),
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
      .map((id) => deleteFormService(id, uid, true, { skipActivity: true })),
  );
}

export const createPresentationProjectService = async (
  uid: string,
  presentationId: string,
  dto: CreatePresentationProjectInput,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(presentationId)) throw new BadRequestError("presentationId inválido.");

  await assertDraftManager(uid, presentationId);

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

  return (await withForms(presentationId, [created.toObject()]))[0];
};

export const getPresentationProjectByIdService = async (
  uid: string,
  presentationId: string,
  projectId: string,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");

  await loadPresentationForActor(uid, presentationId, "view");

  const project = await PresentationProjectRepository.findById(projectId);
  if (!project || project.presentationId?.toString() !== presentationId) {
    throw new NotFoundError("Projeto não encontrado.");
  }
  return (await withForms(presentationId, [project]))[0];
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

  await loadPresentationForActor(uid, presentationId, "view");

  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 20);
  const result = await PresentationProjectRepository.findPaged({ presentationId, page, limit });
  return { ...result, items: await withForms(presentationId, result.items) };
};

export const updatePresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  dto: UpdatePresentationProjectInput,
): Promise<PresentationProject> => {
  if (!Types.ObjectId.isValid(projectId)) throw new BadRequestError("ID inválido.");

  const { doc: presentation } = await loadPresentationForActor(uid, presentationId, "manage");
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
  return (await withForms(presentationId, [updated]))[0];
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

/**
 * Vincula um form da biblioteca do autor (type "single", publicado) ao projeto.
 * O projeto recebe uma CÓPIA (type "presentation", publicada) — editar o original
 * depois não muda as avaliações. Se outro projeto da apresentação já usa a cópia
 * desse mesmo form, ela é reaproveitada (resultados comparáveis entre projetos).
 */
export const linkFormToPresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  sourceFormId: string,
): Promise<PresentationProject> => {
  const { userId, doc: presentation } = await assertDraftManager(uid, presentationId);
  const project = await findProjectInPresentation(presentationId, projectId);

  if (!Types.ObjectId.isValid(sourceFormId)) throw new BadRequestError("formId inválido.");
  const source = await FormRepository.findByIdLean(sourceFormId);
  if (!source || source.isDeleted) throw new NotFoundError("Formulário não encontrado.");
  if (source.type !== "single" || String(source.ownerId) !== userId) {
    throw new ForbiddenError("Só é possível vincular formulários da sua biblioteca.");
  }
  if (source.status !== "published") {
    throw new BadRequestError("Publique o formulário na biblioteca antes de vinculá-lo.");
  }

  const projects = await PresentationProjectRepository.findAllByPresentation(presentationId);
  const presentationFormIds = projects.flatMap((p) => p.formIds ?? []);
  const existingCopy = presentationFormIds.length
    ? await FormModel.findOne({ _id: { $in: presentationFormIds }, originFormId: source._id, isDeleted: false })
        .select("_id")
        .lean()
        .exec()
    : null;

  if (existingCopy && (project.formIds ?? []).some((id) => String(id) === String(existingCopy._id))) {
    throw new ConflictError("Este formulário já está vinculado ao projeto.");
  }

  let copyId = existingCopy ? String(existingCopy._id) : null;
  if (!copyId) {
    copyId = await createPresentationCopy(uid, presentation, source);
    // Form novo: os pesos (que não o conhecem) voltam à média simples.
    if (presentation.settings?.grading?.formWeights) {
      await PresentationModel.updateOne({ _id: presentationId }, { $set: { "settings.grading.formWeights": null } }).exec();
    }
  }

  const updated = await PresentationProjectRepository.addFormId(projectId, copyId);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  return (await withForms(presentationId, [updated]))[0];
};

export const unlinkFormFromPresentationProjectService = async (
  uid: string,
  presentationId: string,
  projectId: string,
  formId: string,
): Promise<PresentationProject> => {
  await assertDraftManager(uid, presentationId);
  const project = await findProjectInPresentation(presentationId, projectId);
  if (!(project.formIds ?? []).some((id) => String(id) === formId)) {
    throw new NotFoundError("Formulário não vinculado a este projeto.");
  }

  const updated = await PresentationProjectRepository.pullFormId(projectId, formId);
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  await releaseUnusedFormCopies(uid, presentationId, [formId]);
  return (await withForms(presentationId, [updated]))[0];
};

// ============================================================
// ATUALIZAR FORMS (cópia atrás da biblioteca)
// ============================================================

export type PresentationFormSyncSkipReason = "not_linked" | "up_to_date" | "origin_unavailable" | "not_owner";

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
  const states = await loadCopiesState(linked);
  const requested = copyIds?.length ? [...new Set(copyIds)] : linked;

  const result: PresentationFormSyncResult = { updated: [], skipped: [] };
  const presentationOid = new Types.ObjectId(presentationId);

  for (const formId of requested) {
    const state = linked.includes(formId) ? states.get(formId) : undefined;
    const skip = (reason: PresentationFormSyncSkipReason) => result.skipped.push({ formId, reason });
    if (!state) { skip("not_linked"); continue; }
    if (!state.originAvailable || !state.origin) { skip("origin_unavailable"); continue; }
    if (!state.outdated) { skip("up_to_date"); continue; }
    if (String(state.origin.ownerId) !== userId) { skip("not_owner"); continue; }

    const newId = await createPresentationCopy(uid, presentation, state.origin);
    const fromOid = new Types.ObjectId(formId);
    const toOid = new Types.ObjectId(newId);
    await PresentationProjectModel.updateMany(
      { presentationId: presentationOid, formIds: fromOid },
      { $set: { "formIds.$": toOid } },
    ).exec();
    await PresentationModel.updateOne(
      { _id: presentationOid, "settings.grading.formWeights.formId": fromOid },
      { $set: { "settings.grading.formWeights.$[w].formId": toOid } },
      { arrayFilters: [{ "w.formId": fromOid }] },
    ).exec();
    await deleteFormService(formId, uid, true, { skipActivity: true });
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
  unlinkFormFromPresentationProjectService,
  syncPresentationFormsService,
};
