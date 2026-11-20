import { Types } from "mongoose";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@utils/errors";
import {
  CompactPresentation,
  Presentation,
  PresentationParticipant,
} from "@app-types/features/presentation/presentation.types";
import { PresentationRepository } from "../repositories/presentation.repository";
import {
  CreatePresentationInput,
  UpdatePresentationInput,
  PresentationTurnInput,
} from "../dtos/presentation.dto";
import { PresentationModel } from "../models/presentation.model";
import { notifyPresentationFinished, notifyPresentationStarted } from "./presentationLifecycleNotifications.service";
import * as userRepo from "@domains/users/repositories/user.repository";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { loadPresentationForActor } from "../helpers/presentationAccess.helper";
import { PresentationProjectRepository } from "../repositories/presentation-project.repository";
import { loadPresentationDisciplines } from "../helpers/presentationDisciplines.helper";
import { materializePresentationEvaluations } from "./presentationEvaluations.service";
import { persistPresentationGrades } from "./presentationResults.service";
import { applyGeneralCommentToCopies, buildPresentationSettingsUpdate } from "../helpers/presentationSettings.helper";
import { gradeScaleOf, syncPresentationGradesOnCopies } from "../helpers/presentationFormGrades.helper";
import { FormModel } from "@domains/forms/models/form.model";
import { PresentationProjectModel } from "../models/presentation-project.model";
import { isPresentationCopyOutdated, type FormOriginState } from "../helpers/presentationFormSync.helper";
import { canEditForm } from "@domains/forms/helpers/canEditForm.helper";
import { emitPresentationCancelled, emitPresentationChanged } from "../helpers/presentationSocket.helper";
import { deletePresentationImage, resolvePresentationImage } from "../helpers/presentationImage.helper";
import { pauseRunningPresentationTimers } from "./presentationTimer.service";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { attachmentStorageService } from "@resources/storage/services/attachmentStorage.service";
import { evaluationAttachmentsPrefix } from "@domains/evaluations/utils/attachments/evaluationAttachment.helper";

const MANAGE_ROLES = ["gerente", "administrador"] as const;

const fmt = <T = Presentation>(doc: unknown): T =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as T;

/** Converte doc do mongoose para Presentation com participantIds extraídos */
function toPresentation(doc: unknown): Presentation {
  const raw = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as any;

  const participantIds: string[] = (raw.participants ?? []).map(
    (p: any) => p.userId?.toString?.() ?? p.userId,
  );

  return { ...raw, participantIds } as Presentation;
}

/**
 * Converte doc para CompactPresentation (sem dados pesados). Com `viewer`, diz se ele gerencia a apresentação — mesma
 * régua de `loadPresentationForActor` (admin, criador ou participante com canManage).
 */
function toCompact(doc: any, viewer?: { userId?: string; isAdmin: boolean }): CompactPresentation {
  const raw = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as any;
  const creatorId = raw.creatorId?.toString?.() ?? raw.creatorId;
  return {
    id: raw.id,
    name: raw.name,
    description: raw.description ?? null,
    image: raw.image ?? null,
    status: raw.status,
    period: raw.period ?? null,
    creatorId,
    participantCount: (raw.participants ?? []).length,
    projectCount: (raw.projectIds ?? []).length,
    ...(viewer && {
      canManage:
        viewer.isAdmin ||
        creatorId === viewer.userId ||
        (raw.participants ?? []).some((p: any) => String(p.userId?.id ?? p.userId) === viewer.userId && p.canManage),
    }),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

/** Iniciar exige ao menos um projeto e todo projeto com ao menos um formulário vinculado. */
async function assertReadyToStart(presentationId: string): Promise<void> {
  const projects = await PresentationProjectRepository.findAllByPresentation(presentationId);
  if (projects.length === 0) {
    throw new BadRequestError("Adicione ao menos um projeto antes de iniciar a apresentação.");
  }
  const withoutForm = projects.filter((p) => !p.formIds?.length);
  if (withoutForm.length > 0) {
    throw new BadRequestError(
      `Vincule ao menos um formulário a cada projeto antes de iniciar (${withoutForm.map((p) => p.name).join(", ")}).`,
    );
  }
}

// ============================================================
// CRUD
// ============================================================

export const createPresentationService = async (
  uid: string,
  dto: CreatePresentationInput,
): Promise<Presentation> => {
  const user = await userRepo.findUserByUid(uid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  if (!MANAGE_ROLES.includes(user.role as (typeof MANAGE_ROLES)[number])) {
    throw new ForbiddenError("Apenas gerentes e administradores podem criar apresentações.");
  }

  const creatorId = user._id as Types.ObjectId;
  const canManage = true;

  const created = await PresentationRepository.create({
    name: dto.name,
    description: dto.description ?? null,
    image: await resolvePresentationImage(dto.image ?? null, null),
    period: dto.period
      ? {
          startDate: dto.period.startDate ? new Date(dto.period.startDate) : null,
          endDate: dto.period.endDate ? new Date(dto.period.endDate) : null,
          timezone: dto.period.timezone ?? null,
        }
      : null,
    status: "draft",
    creatorId,
    participants: [{ userId: creatorId, joinedAt: new Date(), canManage }],
    projectIds: [],
  } as any);

  return toPresentation(created.toObject());
};

export const getPresentationByIdService = async (
  uid: string,
  presentationId: string,
): Promise<Presentation> => {
  await loadPresentationForActor(uid, presentationId, "view");

  const doc = await PresentationRepository.findByIdWithParticipants(presentationId);
  if (!doc || doc.isDeleted) throw new NotFoundError("Apresentação não encontrada.");

  const raw = formatEntityId(doc, { removeV: true, dateToIso: true, deep: true }) as any;

  const participantIds: string[] = (doc.participants ?? []).map(
    (p: any) => p.userId?._id?.toString() ?? p.userId?.toString(),
  );

  const participants: PresentationParticipant[] = (doc.participants ?? []).map((p: any) => {
    const u = p.userId;
    return {
      user: {
        id: u?._id?.toString() ?? u?.toString(),
        name: u?.name ?? "",
        email: u?.email ?? "",
        avatar: u?.avatar,
        role: u?.role ?? "",
      },
      joinedAt: p.joinedAt instanceof Date ? p.joinedAt.toISOString() : String(p.joinedAt),
      canManage: p.canManage ?? false,
    };
  });

  const disciplines = await loadPresentationDisciplines(presentationId);
  return { ...raw, participantIds, participants, disciplines } as Presentation;
};

export const listPresentationsService = async (opts: {
  uid: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: CompactPresentation[]; total: number; page: number; limit: number; totalPages: number }> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 10);

  const user = await userRepo.findUserByUid(opts.uid);
  const userId = user ? (user._id as Types.ObjectId).toString() : undefined;

  const result = await PresentationRepository.findPaged({
    userId,
    status: opts.status,
    search: opts.search,
    page,
    limit,
  });
  const viewer = { userId, isAdmin: user?.role === "administrador" };
  return { ...result, items: result.items.map((doc) => toCompact(doc, viewer)) };
};

export const listAllPresentationsService = async (opts: {
  status?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: CompactPresentation[]; total: number; page: number; limit: number; totalPages: number }> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 20);
  const result = await PresentationRepository.findPaged({ status: opts.status, page, limit });
  return { ...result, items: result.items.map((doc) => toCompact(doc)) };
};

export const updatePresentationService = async (
  uid: string,
  presentationId: string,
  dto: UpdatePresentationInput,
): Promise<Presentation> => {
  const { doc } = await loadPresentationForActor(uid, presentationId, "manage");
  const { settings, ...fields } = dto;
  const hasFieldChanges = Object.values(fields).some((v) => v !== undefined);
  // Encerrada: só a nota de corte muda (a trava fina fica em buildPresentationSettingsUpdate).
  if (doc.status === "finished" && hasFieldChanges) throw new ConflictError("Apresentação encerrada não pode ser editada.");

  const copyIds = settings
    ? [...new Set((await PresentationProjectRepository.findAllByPresentation(presentationId)).flatMap((p) => (p.formIds ?? []).map(String)))]
    : [];
  const previousScale = gradeScaleOf(doc.settings);
  const payload: Record<string, unknown> = settings
    ? buildPresentationSettingsUpdate(doc.status, settings, copyIds, previousScale)
    : {};
  if (dto.name !== undefined) payload.name = dto.name;
  if (dto.description !== undefined) payload.description = dto.description;
  const previousImageId = doc.image?.imageId ?? null;
  if (dto.image !== undefined) payload.image = await resolvePresentationImage(dto.image, doc.image);
  if (dto.period !== undefined) {
    payload.period = dto.period
      ? {
          startDate: dto.period.startDate ? new Date(dto.period.startDate) : null,
          endDate: dto.period.endDate ? new Date(dto.period.endDate) : null,
          timezone: dto.period.timezone ?? null,
        }
      : null;
  }

  const updated = await PresentationRepository.updateById(presentationId, payload as any);
  if (!updated) throw new NotFoundError("Apresentação não encontrada.");
  // Avatar trocado ou removido: o arquivo anterior sai do storage (só depois do update gravado).
  if (dto.image !== undefined && previousImageId && previousImageId !== (payload.image as { imageId?: string } | null)?.imageId) {
    await deletePresentationImage(previousImageId);
  }
  if (settings?.forms?.allowGeneralComment !== undefined) {
    await applyGeneralCommentToCopies(copyIds, settings.forms.allowGeneralComment);
  }
  // Escala/média das cópias acompanham a apresentação só em rascunho (depois, a estrutura delas trava).
  if (settings?.grading && updated.status === "draft") {
    await syncPresentationGradesOnCopies(copyIds, previousScale, gradeScaleOf(updated.settings));
  }
  return toPresentation(updated);
};

export interface PresentationFormUsage {
  id: string;
  name: string;
  status: string;
  maxGrade: number;
  passingGrade: number | null;
  syncFormGrades: boolean;
  /** Cópia deste form na apresentação (o id que o sync recebe). */
  copyId: string;
  projectCount: number;
  /** A cópia ficou atrás da versão atual da biblioteca. */
  outdated: boolean;
  /** Dá para atualizar agora: desatualizada, apresentação em rascunho e o usuário a gerencia. */
  canSync: boolean;
}

/**
 * Apresentações que usam cópias de um formulário da biblioteca, entre as que o usuário participa. Só quem edita o
 * formulário (`canEditForm`) consulta; para os outros a lista vem vazia (não revela onde o form de outra pessoa é usado).
 */
export const listPresentationFormUsageService = async (uid: string, formId: string): Promise<PresentationFormUsage[]> => {
  if (!Types.ObjectId.isValid(formId)) throw new BadRequestError("formId inválido.");
  const user = await userRepo.findUserByUid(uid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  const userId = user._id as Types.ObjectId;

  const source = await FormModel.findOne({ _id: formId, type: "single" })
    .select("title description header sections scoring settings.evaluation status isDeleted updatedAt type ownerId eventId")
    .lean()
    .exec();
  if (!source || !(await canEditForm(source, { uid, userId: String(userId) }))) return [];

  const copies = await FormModel.find({ originFormId: source._id, type: "presentation", isDeleted: { $ne: true } })
    .select("_id originContentHash createdAt")
    .lean()
    .exec();
  if (copies.length === 0) return [];
  const copyById = new Map(copies.map((c) => [String(c._id), c]));

  const projects = await PresentationProjectModel.find({ formIds: { $in: copies.map((c) => c._id) } })
    .select("presentationId formIds")
    .lean()
    .exec();
  // Cada apresentação tem UMA cópia do form, compartilhada pelos projetos dela.
  const usageByPresentation = new Map<string, { copyId: string; projectCount: number }>();
  for (const project of projects) {
    const copyId = (project.formIds ?? []).map(String).find((id) => copyById.has(id));
    if (!copyId) continue;
    const key = String(project.presentationId);
    const usage = usageByPresentation.get(key) ?? { copyId, projectCount: 0 };
    usage.projectCount += 1;
    usageByPresentation.set(key, usage);
  }
  if (usageByPresentation.size === 0) return [];

  const presentations = await PresentationModel.find({ _id: { $in: [...usageByPresentation.keys()] }, "participants.userId": userId })
    .select("name status settings.grading creatorId participants")
    .sort({ updatedAt: -1 })
    .lean()
    .exec();
  return presentations.map((p) => {
    const usage = usageByPresentation.get(String(p._id))!;
    const outdated = isPresentationCopyOutdated(copyById.get(usage.copyId)!, source as unknown as FormOriginState);
    const canManage =
      String(p.creatorId) === String(userId) ||
      !!p.participants?.some((participant) => String(participant.userId) === String(userId) && participant.canManage);
    return {
      id: String(p._id),
      name: p.name,
      status: p.status,
      ...gradeScaleOf(p.settings),
      copyId: usage.copyId,
      projectCount: usage.projectCount,
      outdated,
      canSync: outdated && p.status === "draft" && canManage,
    };
  });
};

export const startPresentationService = async (
  uid: string,
  presentationId: string,
): Promise<Presentation> => {
  const { doc, userId } = await loadPresentationForActor(uid, presentationId, "manage");
  if (doc.status !== "draft") throw new ConflictError("Apenas apresentações em rascunho podem ser iniciadas.");
  await assertReadyToStart(presentationId);

  const updated = await PresentationRepository.transitionStatus(presentationId, "draft", {
    status: "in_progress",
    startedAt: new Date(),
  } as any);
  if (!updated) throw new ConflictError("A apresentação já foi iniciada.");

  // Sem avaliações a apresentação não serve para nada: se a materialização falhar, volta para rascunho.
  try {
    await materializePresentationEvaluations(presentationId);
  } catch (err) {
    await PresentationRepository.transitionStatus(presentationId, "in_progress", { status: "draft", startedAt: null } as any);
    throw err;
  }
  emitPresentationChanged(presentationId, "lifecycle");
  void notifyPresentationStarted(presentationId, userId);
  return toPresentation(updated);
};

export const finishPresentationService = async (
  uid: string,
  presentationId: string,
): Promise<Presentation> => {
  const { doc, userId } = await loadPresentationForActor(uid, presentationId, "manage");
  if (doc.status !== "in_progress") throw new ConflictError("Apenas apresentações em andamento podem ser encerradas.");

  const updated = await PresentationRepository.transitionStatus(presentationId, "in_progress", {
    status: "finished",
    finishedAt: new Date(),
  } as any);
  if (!updated) throw new ConflictError("A apresentação já foi encerrada.");
  // A nota final de cada projeto fica gravada nele (resultado congelado no encerramento).
  await persistPresentationGrades(presentationId, updated.settings);
  await pauseRunningPresentationTimers(presentationId);
  emitPresentationChanged(presentationId, "lifecycle");
  void notifyPresentationFinished(presentationId, userId);
  return toPresentation(updated);
};

/**
 * Cancelar = reiniciar: volta para rascunho e descarta tudo o que o início criou (avaliações e respostas, anexos,
 * cronômetros e a vez). Avaliador externo ganha a avaliação de novo ao abrir o link depois do próximo início.
 */
export const cancelPresentationService = async (
  uid: string,
  presentationId: string,
): Promise<Presentation> => {
  const { doc, userId } = await loadPresentationForActor(uid, presentationId, "manage");
  if (doc.status !== "in_progress") throw new ConflictError("Apenas apresentações em andamento podem ser canceladas.");

  const updated = await PresentationRepository.transitionStatus(presentationId, "in_progress", {
    status: "draft",
    startedAt: null,
    currentProjectId: null,
    presentedProjectIds: [],
  } as any);
  if (!updated) throw new ConflictError("A apresentação já não está em andamento.");

  const withFiles = await EvaluationModel.find({ presentationId, "attachments.0": { $exists: true } }).select("_id").lean().exec();
  await Promise.allSettled(
    withFiles.map((row) => attachmentStorageService.deleteByPrefix(evaluationAttachmentsPrefix(String(row._id)))),
  );
  await Promise.all([
    EvaluationModel.deleteMany({ presentationId }).exec(),
    PresentationProjectModel.updateMany({ presentationId }, { $set: { timer: null } }).exec(),
  ]);
  const actor = await userRepo.findUserByUid(uid);
  emitPresentationCancelled(presentationId, { presentationName: doc.name, actorId: userId, actorName: actor?.name ?? null });
  return toPresentation(updated);
};

/**
 * Modo "um projeto por vez": liberar torna o projeto a vez atual (o anterior passa a "já apresentado" e continua
 * aberto para quem não terminou); encerrar a vez manda a atual para "já apresentado" sem liberar outra.
 */
export const presentationTurnService = async (
  uid: string,
  presentationId: string,
  dto: PresentationTurnInput,
): Promise<Presentation> => {
  const { doc } = await loadPresentationForActor(uid, presentationId, "manage");
  if (doc.status !== "in_progress") throw new ConflictError("A vez dos projetos só é conduzida com a apresentação em andamento.");
  if (doc.settings?.evaluation?.mode !== "sequential") {
    throw new ConflictError("Esta apresentação está no modo livre — todos os projetos já estão abertos.");
  }

  const current = doc.currentProjectId ? String(doc.currentProjectId) : null;
  const update: Record<string, unknown> = {};
  if (dto.action === "release") {
    if (!(doc.projectIds ?? []).some((id) => String(id) === dto.projectId)) throw new NotFoundError("Projeto não encontrado.");
    if (current === dto.projectId) return toPresentation(doc);
    update.$set = { currentProjectId: new Types.ObjectId(dto.projectId) };
  } else {
    if (!current) return toPresentation(doc);
    update.$set = { currentProjectId: null };
  }
  if (current) update.$addToSet = { presentedProjectIds: new Types.ObjectId(current) };

  // Filtro pela vez lida: dois gestores clicando juntos não se atropelam (o segundo recebe 409 e recarrega).
  const updated = await PresentationModel.findOneAndUpdate(
    { _id: presentationId, status: "in_progress", currentProjectId: doc.currentProjectId ?? null },
    update,
    { new: true },
  )
    .lean()
    .exec();
  if (!updated) throw new ConflictError("A vez mudou enquanto isso — recarregue para ver o projeto atual.");
  // Só o projeto da vez corre: o que saiu da vez tem o cronômetro pausado.
  if (current) await pauseRunningPresentationTimers(presentationId, { projectIds: [current] });
  emitPresentationChanged(presentationId, "turn");
  return toPresentation(updated);
};

export const deletePresentationService = async (
  uid: string,
  presentationId: string,
): Promise<void> => {
  const { isCreator, isAdmin, doc } = await loadPresentationForActor(uid, presentationId, "view");
  if (!isCreator && !isAdmin) {
    throw new ForbiddenError("Apenas o criador ou administradores podem excluir a apresentação.");
  }

  await PresentationRepository.softDelete(presentationId);
  // A exclusão não tem volta pela interface: o avatar não fica órfão no storage.
  await deletePresentationImage(doc.image?.imageId);
};

// ============================================================
// PARTICIPANTES
// ============================================================

// Adiciona em lote. Quem já participa é ignorado (dois gestores adicionando ao mesmo tempo); se algum id
// não for de um usuário ativo, nada entra — tudo ou nada.
export const addParticipantsService = async (
  uid: string,
  presentationId: string,
  targetUserIds: string[],
): Promise<Presentation> => {
  const { doc } = await loadPresentationForActor(uid, presentationId, "manage");
  if (doc.status === "finished") throw new ConflictError("Apresentação encerrada não aceita novos participantes.");

  const current = new Set((doc.participants ?? []).map((p) => p.userId?.toString()));
  const ids = [...new Set(targetUserIds)].filter((id) => !current.has(id));
  if (ids.length === 0) throw new ConflictError("Esses usuários já são participantes.");

  const users = await userRepo.findActiveUsersByIdsLean(ids);
  if (users.length !== ids.length) throw new BadRequestError("Algum dos usuários não existe ou não está ativo.");

  const joinedAt = new Date();
  const updated = await PresentationRepository.addParticipants(
    presentationId,
    users.map((u) => ({
      userId: u._id as Types.ObjectId,
      joinedAt,
      canManage: MANAGE_ROLES.includes(u.role as (typeof MANAGE_ROLES)[number]),
    })),
  );
  if (!updated) throw new NotFoundError("Apresentação não encontrada.");
  // Entrar não cria avaliações: o participante avalia o que lhe for designado ou o que pegar dos vínculos abertos.
  return toPresentation(updated);
};

export const removeParticipantService = async (
  uid: string,
  presentationId: string,
  targetUserId: string,
): Promise<Presentation> => {
  if (!Types.ObjectId.isValid(targetUserId)) throw new BadRequestError("userId inválido.");
  const { doc } = await loadPresentationForActor(uid, presentationId, "manage");
  // Depois de iniciada, as avaliações do participante já existem — removê-lo as deixaria órfãs.
  if (doc.status !== "draft") throw new ConflictError("Participantes só podem ser removidos antes de iniciar a apresentação.");

  const creatorId = doc.creatorId?.toString();
  if (targetUserId === creatorId) {
    throw new ForbiddenError("O criador não pode ser removido da apresentação.");
  }

  const updated = await PresentationRepository.removeParticipant(presentationId, targetUserId);
  if (!updated) throw new NotFoundError("Apresentação não encontrada.");
  // Deixa de avaliar os formulários para os quais foi designado; o que ficar sem ninguém volta a ser aberto.
  const presentationOid = new Types.ObjectId(presentationId);
  await PresentationProjectModel.updateMany(
    { presentationId: presentationOid },
    { $pull: { "formEvaluators.$[].evaluatorIds": new Types.ObjectId(targetUserId) } },
  ).exec();
  await PresentationProjectModel.updateMany(
    { presentationId: presentationOid },
    { $pull: { formEvaluators: { evaluatorIds: { $size: 0 } } } },
  ).exec();
  return toPresentation(updated);
};

export const PresentationService = {
  createPresentationService,
  getPresentationByIdService,
  listPresentationsService,
  listAllPresentationsService,
  updatePresentationService,
  startPresentationService,
  finishPresentationService,
  cancelPresentationService,
  presentationTurnService,
  deletePresentationService,
  addParticipantsService,
  listPresentationFormUsageService,
  removeParticipantService,
};
