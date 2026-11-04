import { ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { TemplateDisciplineRepository } from "../repositories/template-discipline.repository";
import { TemplateDiscipline, TemplateVisibility } from "@app-types/features/template/template.types";
import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import {
  processAcademicResponsiblesForCreate,
  processAcademicResponsiblesForUpdate,
} from "@utils/helpers/academicResponsible/academicResponsibleImage.helper";
import { assertTemplatePermission } from "@domains/templates/shared/templatePermission.helper";

const fmt = (doc: unknown): TemplateDiscipline =>
  formatEntityId(doc, { removeV: true, dateToIso: true, deep: false }) as TemplateDiscipline;

/** `ownerId` do template já é o _id do Mongo (string) — resolve o ator (Firebase UID) pra comparar de igual pra igual. */
const resolveActorId = async (uid?: string | null): Promise<string | null> => {
  const oid = await resolveUserObjectId(uid);
  return oid ? String(oid) : null;
};

type CreateOpts = {
  name: string;
  description?: string;
  avatarUrl?: string | null;
  academicResponsibles?: AcademicResponsible[];
  tags?: string[];
  ownerId?: string | null;
};

/** Sempre nasce `personal` — promover a `shared`/`global` é uma ação separada (ver setVisibilityService). */
export const createTemplateService = async (opts: CreateOpts): Promise<TemplateDiscipline> => {
  const { name, description = "", tags = [], ownerId = null } = opts;

  const exists = await TemplateDisciplineRepository.findTemplateByName(name);
  if (exists) throw new ConflictError("Já existe um template com esse nome");

  const ownerOid = await resolveUserObjectId(ownerId);
  const academicResponsibles = await processAcademicResponsiblesForCreate(opts.academicResponsibles);

  const createdDoc = await TemplateDisciplineRepository.createTemplate({
    name,
    description,
    templateType: "discipline",
    avatarUrl: opts.avatarUrl ?? null,
    academicResponsibles,
    tags,
    ownerId: ownerOid,
    visibility: "personal",
    usageCount: 0,
    createdBy: ownerOid,
  });

  return fmt(createdDoc);
};

/** Lista com paginação e filtros — `personal` de terceiros nunca aparece, salvo pra admin. */
export const listTemplatesService = async ({
  search = "",
  templateType,
  tags,
  includeArchived = false,
  includeDeleted = false,
  requesterId,
  isAdmin = false,
  ownership,
  sort,
  page = 1,
  limit = 20,
}: {
  search?: string;
  templateType?: string | null;
  tags?: string[] | null;
  includeArchived?: boolean;
  includeDeleted?: boolean;
  requesterId?: string | null;
  isAdmin?: boolean;
  ownership?: "mine" | "all" | null;
  sort?: string | null;
  page?: number;
  limit?: number;
}): Promise<{
  items: TemplateDiscipline[];
  total: number;
  page: number;
  limit: number;
  counts: { all: number; mine: number };
}> => {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const safePage = Math.max(1, page);
  const skip = (safePage - 1) * safeLimit;

  const requesterOidStr = await resolveActorId(requesterId);

  const sharedFindOpts = { search, templateType, tags, includeArchived, includeDeleted, requesterId: requesterOidStr, isAdmin };

  const [itemsRaw, total, allCount, mineCount] = await Promise.all([
    TemplateDisciplineRepository.findTemplatesPaged({ ...sharedFindOpts, ownership, sort, skip, limit: safeLimit }),
    TemplateDisciplineRepository.countTemplates({ ...sharedFindOpts, ownership }),
    // contadores pros pills "Todos"/"Meus templates" — sempre calculados nos
    // dois escopos, independente do `ownership` pedido nesta chamada, pra
    // popular os dois labels de uma vez sem o front precisar de 2 requests.
    TemplateDisciplineRepository.countTemplates({ ...sharedFindOpts, ownership: "all" }),
    requesterOidStr
      ? TemplateDisciplineRepository.countTemplates({ ...sharedFindOpts, ownership: "mine" })
      : Promise.resolve(0),
  ]);

  return {
    items: (itemsRaw ?? []).map((d) => fmt(d)),
    total,
    page: safePage,
    limit: safeLimit,
    counts: { all: allCount, mine: mineCount },
  };
};

const getTemplateDocByIdOrThrow = async (id: string) => {
  const tplDoc = await TemplateDisciplineRepository.findTemplateByIdLean(id);
  if (!tplDoc) throw new NotFoundError("Template não encontrado");
  return tplDoc;
};

/** Get by id, respeitando visibilidade (`view`) — usado no caminho de leitura pública. */
export const getTemplateByIdService = async (
  id: string,
  requesterId: string | null,
  isAdmin: boolean,
): Promise<TemplateDiscipline> => {
  const tplDoc = await getTemplateDocByIdOrThrow(id);
  const tpl = fmt(tplDoc);
  const requesterOidStr = await resolveActorId(requesterId);
  assertTemplatePermission(tpl, requesterOidStr, isAdmin, "view");
  return tpl;
};

/** Duplica um template existente — cópia sempre nasce `personal`, dono = quem duplicou. Espelha duplicateFormTemplateService (form-template.service.ts). Só exige permissão de visualização (não de edição) sobre o original. */
export const duplicateTemplateService = async (
  id: string,
  actorUid: string,
  isAdmin: boolean,
): Promise<TemplateDiscipline> => {
  const original = await getTemplateByIdService(id, actorUid, isAdmin);
  const actorOid = await resolveUserObjectId(actorUid);

  const created = await TemplateDisciplineRepository.createTemplate({
    name: `${original.name} (cópia)`,
    description: original.description ?? "",
    templateType: "discipline",
    avatarUrl: original.avatarUrl ?? null,
    academicResponsibles: original.academicResponsibles ?? [],
    tags: original.tags ?? [],
    ownerId: actorOid,
    visibility: "personal",
    usageCount: 0,
    createdBy: actorOid,
  });

  return fmt(created);
};

export const updateTemplateService = async (
  id: string,
  updates: {
    name?: string;
    description?: string;
    avatarUrl?: string | null;
    academicResponsibles?: AcademicResponsible[];
    tags?: string[];
    isEditableByOthers?: boolean;
  },
  actorId: string,
  isAdmin: boolean,
): Promise<TemplateDiscipline> => {
  const tplDoc = await getTemplateDocByIdOrThrow(id);
  const tpl = fmt(tplDoc);
  const actorOidStr = await resolveActorId(actorId);
  assertTemplatePermission(tpl, actorOidStr, isAdmin, "edit");

  let academicResponsibles = updates.academicResponsibles;
  if (academicResponsibles) {
    academicResponsibles = await processAcademicResponsiblesForUpdate(
      tplDoc.academicResponsibles,
      academicResponsibles,
    );
  }

  const updatedDoc = await TemplateDisciplineRepository.updateTemplateById(id, {
    ...updates,
    ...(academicResponsibles ? { academicResponsibles } : {}),
    updatedBy: actorOidStr ? await resolveUserObjectId(actorOidStr) : null,
  });
  if (!updatedDoc) throw new NotFoundError("Template não encontrado");

  return fmt(updatedDoc);
};

/** personal→shared (dono ou admin) / qualquer→global (admin only) — RDN 4.2/4.4. */
export const setVisibilityService = async (
  id: string,
  targetVisibility: Extract<TemplateVisibility, "shared" | "global">,
  actorId: string,
  isAdmin: boolean,
): Promise<TemplateDiscipline> => {
  const tplDoc = await getTemplateDocByIdOrThrow(id);
  const tpl = fmt(tplDoc);
  const actorOidStr = await resolveActorId(actorId);

  if (targetVisibility === "global") {
    assertTemplatePermission(tpl, actorOidStr, isAdmin, "toGlobal");
  } else {
    assertTemplatePermission(tpl, actorOidStr, isAdmin, "toShared");
    if (tpl.visibility !== "personal") {
      throw new ConflictError("Template já não é mais personal.");
    }
  }

  const updatedDoc = await TemplateDisciplineRepository.updateTemplateById(id, {
    visibility: targetVisibility,
    updatedBy: actorOidStr ? await resolveUserObjectId(actorOidStr) : null,
  });
  if (!updatedDoc) throw new NotFoundError("Template não encontrado");
  return fmt(updatedDoc);
};

/**
 * incrementUsageService (quando usuário aplica/usa o template)
 */
export const incrementUsageService = async (id: string): Promise<TemplateDiscipline> => {
  const tplDoc = await TemplateDisciplineRepository.incrementUsage(id);
  if (!tplDoc) throw new NotFoundError("Template não encontrado");
  return fmt(tplDoc);
};

/** Top N por `lastUsedAt` — consumido pelo orquestrador de "Usados recentemente" (shared/recentTemplates.service.ts), que combina com FormTemplate e corta em 25 no total. */
export const listRecentlyUsedTemplatesService = async ({
  requesterId,
  isAdmin = false,
  limit = 25,
}: {
  requesterId?: string | null;
  isAdmin?: boolean;
  limit?: number;
}): Promise<TemplateDiscipline[]> => {
  const requesterOidStr = await resolveActorId(requesterId);
  const docs = await TemplateDisciplineRepository.findRecentlyUsedTemplates({ requesterId: requesterOidStr, isAdmin, limit });
  return docs.map((d) => fmt(d));
};

export const archiveTemplateService = async (
  id: string,
  actorId: string,
  isAdmin: boolean,
): Promise<TemplateDiscipline> => {
  const tplDoc = await getTemplateDocByIdOrThrow(id);
  const actorOidStr = await resolveActorId(actorId);
  assertTemplatePermission(fmt(tplDoc), actorOidStr, isAdmin, "archive");

  const updated = await TemplateDisciplineRepository.archiveTemplateById(id, actorOidStr ?? undefined);
  if (!updated) throw new NotFoundError("Template não encontrado");
  return fmt(updated);
};

export const unarchiveTemplateService = async (
  id: string,
  actorId: string,
  isAdmin: boolean,
): Promise<TemplateDiscipline> => {
  const tplDoc = await getTemplateDocByIdOrThrow(id);
  const actorOidStr = await resolveActorId(actorId);
  assertTemplatePermission(fmt(tplDoc), actorOidStr, isAdmin, "archive");

  const updated = await TemplateDisciplineRepository.unarchiveTemplateById(id);
  if (!updated) throw new NotFoundError("Template não encontrado");
  return fmt(updated);
};

/**
 * Soft / Hard delete
 */
export const deleteTemplateService = async (
  id: string,
  actorId: string,
  isAdmin: boolean,
  hard = false,
): Promise<TemplateDiscipline | null> => {
  const tplDoc = await getTemplateDocByIdOrThrow(id);
  const actorOidStr = await resolveActorId(actorId);
  assertTemplatePermission(fmt(tplDoc), actorOidStr, isAdmin, "delete");

  if (hard) {
    const deleted = await TemplateDisciplineRepository.hardDeleteTemplateById(id);
    if (!deleted) throw new NotFoundError("Template não encontrado");
    return fmt(deleted);
  }

  const deleted = await TemplateDisciplineRepository.softDeleteTemplateById(id, actorOidStr ?? undefined);
  if (!deleted) throw new NotFoundError("Template não encontrado");
  return fmt(deleted);
};

export type BulkTemplateActionResult = {
  archived?: string[];
  deleted?: string[];
  failed: { id: string; reason: string }[];
};

/**
 * Loop sequencial (não transacional) — mesmo padrão de
 * deleteManyDisciplinesService (discipline.services.ts): item com erro (sem
 * permissão, não encontrado) não aborta o lote, entra em `failed` e os
 * demais continuam. archive/delete continuam owner-ou-admin only, sem
 * exceção por isEditableByOthers (mesma regra do single-item).
 */
export const bulkArchiveTemplatesService = async (
  ids: string[],
  actorId: string,
  isAdmin: boolean,
): Promise<BulkTemplateActionResult> => {
  const archived: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await archiveTemplateService(id, actorId, isAdmin);
      archived.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao arquivar template") });
    }
  }

  return { archived, failed };
};

export const bulkDeleteTemplatesService = async (
  ids: string[],
  actorId: string,
  isAdmin: boolean,
  hard = false,
): Promise<BulkTemplateActionResult> => {
  const deleted: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await deleteTemplateService(id, actorId, isAdmin, hard);
      deleted.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao remover template") });
    }
  }

  return { deleted, failed };
};

export const TemplateDisciplineService = {
  createTemplateService,
  listTemplatesService,
  getTemplateByIdService,
  updateTemplateService,
  setVisibilityService,
  duplicateTemplateService,
  incrementUsageService,
  listRecentlyUsedTemplatesService,
  archiveTemplateService,
  unarchiveTemplateService,
  deleteTemplateService,
  bulkArchiveTemplatesService,
  bulkDeleteTemplatesService,
};
