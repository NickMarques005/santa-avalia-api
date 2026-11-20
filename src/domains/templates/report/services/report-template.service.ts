import { ReportTemplateRepository } from "../repositories/report-template.repository";
import { ReportTemplate } from "@app-types/features/reportTemplate/reportTemplate.types";
import { TemplateVisibility } from "@app-types/features/template/template.types";
import { ReportContext, ReportFormatType, ReportType } from "@app-types/models/report.model.types";
import { ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { assertTemplatePermission } from "@domains/templates/shared/templatePermission.helper";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import { assertReportTemplateConfig } from "../helpers/assertReportTemplateConfig.helper";
import { claimReportLogo, releaseReportLogo, swapReportLogo } from "@domains/reports/helpers/reportLogoAssets.helper";
import type { CreateReportTemplateInput, UpdateReportTemplateInput } from "../dtos/report-template.dto";

const fmt = createEntityFormatter<ReportTemplate>();

/** `ownerId` do template já é o _id do Mongo (string) — resolve o ator (Firebase UID) pra comparar de igual pra igual. */
const resolveActorId = async (uid?: string | null): Promise<string | null> => {
  const oid = await resolveUserObjectId(uid);
  return oid ? String(oid) : null;
};

/** Sempre nasce `personal` — promover a `shared`/`global` é uma edição separada (ver setVisibilityService). */
export const createReportTemplateService = async (
  input: CreateReportTemplateInput & { ownerId?: string | null },
): Promise<ReportTemplate> => {
  assertReportTemplateConfig(input);

  const ownerOid = await resolveUserObjectId(input.ownerId);
  const created = await ReportTemplateRepository.create({
    title: input.title,
    description: input.description ?? "",
    templateType: "report",
    context: input.context ?? "event",
    reportType: input.reportType,
    format: input.format,
    blocks: input.blocks,
    blockParams: input.blockParams,
    groupBy: input.groupBy ?? null,
    appearance: (await claimReportLogo(input.appearance)) ?? null,
    visibility: "personal",
    ownerId: ownerOid,
    tags: input.tags ?? [],
    usageCount: 0,
    createdBy: ownerOid,
  });
  return fmt(created);
};

export const listReportTemplatesService = async ({
  search = "",
  tags,
  context,
  reportType,
  format,
  requesterId = null,
  isAdmin = false,
  includeArchived = false,
  ownership,
  sort,
  page = 1,
  limit = 20,
}: {
  search?: string;
  tags?: string[] | null;
  context?: ReportContext | null;
  reportType?: ReportType | null;
  format?: ReportFormatType | null;
  requesterId?: string | null;
  isAdmin?: boolean;
  includeArchived?: boolean;
  ownership?: "mine" | "all" | null;
  sort?: string | null;
  page?: number;
  limit?: number;
}) => {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const safePage = Math.max(1, page);
  const skip = (safePage - 1) * safeLimit;

  const requesterOidStr = await resolveActorId(requesterId);
  const sharedFindOpts = { search, tags, context, reportType, format, requesterId: requesterOidStr, isAdmin, includeArchived };

  const [rawItems, total, allCount, mineCount] = await Promise.all([
    ReportTemplateRepository.findPaged({ ...sharedFindOpts, ownership, sort, skip, limit: safeLimit }),
    ReportTemplateRepository.count({ ...sharedFindOpts, ownership }),
    // contadores dos pills "Todos"/"Meus modelos" — sempre nos dois escopos (já respeitam os demais filtros).
    ReportTemplateRepository.count({ ...sharedFindOpts, ownership: "all" }),
    requesterOidStr ? ReportTemplateRepository.count({ ...sharedFindOpts, ownership: "mine" }) : Promise.resolve(0),
  ]);

  return {
    items: rawItems.map((t) => fmt<ReportTemplate>(t)),
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.ceil(total / safeLimit),
    counts: { all: allCount, mine: mineCount },
  };
};

export const getReportTemplateByIdService = async (id: string): Promise<ReportTemplate> => {
  const found = await ReportTemplateRepository.findById(id);
  if (!found) throw new NotFoundError("Template não encontrado.");
  return fmt(found);
};

/** Leitura/uso com regra de visibilidade: `shared`/`global` qualquer um vê, `personal` só o dono (ou admin). */
export const getVisibleReportTemplateService = async (
  id: string,
  requesterUid: string,
  isAdmin = false,
): Promise<ReportTemplate> => {
  const template = await getReportTemplateByIdService(id);
  assertTemplatePermission(template, await resolveActorId(requesterUid), isAdmin, "view");
  return template;
};

export const updateReportTemplateService = async (
  id: string,
  updates: UpdateReportTemplateInput,
  actorUid: string,
  isAdmin: boolean,
): Promise<ReportTemplate> => {
  const template = await getReportTemplateByIdService(id);
  assertTemplatePermission(template, await resolveActorId(actorUid), isAdmin, "edit");

  // Valida o resultado MESCLADO (trocar o tipo com peças do tipo antigo é erro, não limpeza silenciosa).
  const has = (key: keyof UpdateReportTemplateInput) => Object.prototype.hasOwnProperty.call(updates, key);
  assertReportTemplateConfig({
    context: updates.context ?? template.context,
    reportType: updates.reportType ?? template.reportType,
    blocks: has("blocks") ? updates.blocks : template.blocks,
    blockParams: has("blockParams") ? updates.blockParams : template.blockParams,
    groupBy: has("groupBy") ? updates.groupBy : template.groupBy,
  });

  const updatedByOid = await resolveUserObjectId(actorUid);
  const nextUpdates = has("appearance")
    ? { ...updates, appearance: (await swapReportLogo(template.appearance, updates.appearance)) ?? null }
    : updates;
  const updated = await ReportTemplateRepository.updateById(id, { ...nextUpdates, updatedBy: updatedByOid });
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

/** personal→shared (dono ou admin) / qualquer→global (admin only) — RDN 4.2/4.4. */
export const setVisibilityService = async (
  id: string,
  targetVisibility: Extract<TemplateVisibility, "shared" | "global">,
  actorUid: string,
  isAdmin: boolean,
): Promise<ReportTemplate> => {
  const template = await getReportTemplateByIdService(id);
  const actorOidStr = await resolveActorId(actorUid);

  if (targetVisibility === "global") {
    assertTemplatePermission(template, actorOidStr, isAdmin, "toGlobal");
  } else {
    assertTemplatePermission(template, actorOidStr, isAdmin, "toShared");
    if (template.visibility !== "personal") throw new ConflictError("Template já não é mais personal.");
  }

  const updatedByOid = await resolveUserObjectId(actorUid);
  const updated = await ReportTemplateRepository.updateById(id, { visibility: targetVisibility, updatedBy: updatedByOid });
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

export const archiveReportTemplateService = async (id: string, actorUid: string, isAdmin: boolean): Promise<ReportTemplate> => {
  const template = await getReportTemplateByIdService(id);
  const actorOidStr = await resolveActorId(actorUid);
  assertTemplatePermission(template, actorOidStr, isAdmin, "archive");

  const updated = await ReportTemplateRepository.archiveById(id, actorOidStr ?? undefined);
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

export const unarchiveReportTemplateService = async (id: string, actorUid: string, isAdmin: boolean): Promise<ReportTemplate> => {
  const template = await getReportTemplateByIdService(id);
  assertTemplatePermission(template, await resolveActorId(actorUid), isAdmin, "archive");

  const updated = await ReportTemplateRepository.unarchiveById(id);
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

export const incrementReportTemplateUsageService = async (id: string): Promise<ReportTemplate> => {
  const updated = await ReportTemplateRepository.incrementUsage(id);
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

/**
 * Conta um uso do template ao gerar um relatório a partir dele (`templateId` do generate).
 * Exige que o ator possa VER o template; nunca lança — o uso é estatística, não pode derrubar a geração.
 */
export const registerReportTemplateUsageService = async (id: string, actorUid: string, isAdmin: boolean): Promise<void> => {
  try {
    await getVisibleReportTemplateService(id, actorUid, isAdmin);
    await ReportTemplateRepository.incrementUsage(id);
  } catch (err) {
    console.error("(registerReportTemplateUsageService) Não foi possível contar o uso do template:", err);
  }
};

/** Top N por `lastUsedAt` — consumido pelo orquestrador de "Usados recentemente" (shared/recentTemplates.service.ts). */
export const listRecentlyUsedReportTemplatesService = async ({
  requesterId,
  isAdmin = false,
  limit = 25,
}: {
  requesterId?: string | null;
  isAdmin?: boolean;
  limit?: number;
}): Promise<ReportTemplate[]> => {
  const docs = await ReportTemplateRepository.findRecentlyUsed({
    requesterId: await resolveActorId(requesterId),
    isAdmin,
    limit,
  });
  return docs.map((d) => fmt<ReportTemplate>(d));
};

export const deleteReportTemplateService = async (id: string, actorUid: string, isAdmin: boolean, hard = false): Promise<void> => {
  const template = await getReportTemplateByIdService(id);
  assertTemplatePermission(template, await resolveActorId(actorUid), isAdmin, "delete");

  if (hard) {
    const deleted = await ReportTemplateRepository.hardDeleteById(id);
    if (!deleted) throw new NotFoundError("Template não encontrado.");
    await releaseReportLogo(deleted.appearance);
    return;
  }

  const deleted = await ReportTemplateRepository.softDeleteById(id, await resolveUserObjectId(actorUid));
  if (!deleted) throw new NotFoundError("Template não encontrado.");
};

/** Duplica — sempre nasce `personal` do ator que duplicou; exige só permissão de visualização. */
export const duplicateReportTemplateService = async (id: string, actorUid: string, isAdmin: boolean): Promise<ReportTemplate> => {
  await getVisibleReportTemplateService(id, actorUid, isAdmin);
  const original = await ReportTemplateRepository.findByIdLean(id);
  if (!original) throw new NotFoundError("Template não encontrado.");

  const actorOid = await resolveUserObjectId(actorUid);
  const created = await ReportTemplateRepository.create({
    title: `${original.title} (cópia)`.slice(0, 120),
    description: original.description ?? "",
    templateType: "report",
    context: original.context,
    reportType: original.reportType,
    format: original.format,
    blocks: original.blocks,
    blockParams: original.blockParams,
    groupBy: original.groupBy ?? null,
    // A cópia é dona da própria referência da logo (a do original segue com ele).
    appearance: (await claimReportLogo(original.appearance)) ?? null,
    visibility: "personal",
    ownerId: actorOid,
    tags: original.tags ?? [],
    usageCount: 0,
    createdBy: actorOid,
  });
  return fmt(created);
};

export type BulkReportTemplateActionResult = {
  archived?: string[];
  deleted?: string[];
  failed: { id: string; reason: string }[];
};

/** Loop sequencial (não transacional): item com erro não aborta o lote, entra em `failed` — igual aos outros templates. */
export const bulkArchiveReportTemplatesService = async (
  ids: string[],
  actorUid: string,
  isAdmin: boolean,
): Promise<BulkReportTemplateActionResult> => {
  const archived: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await archiveReportTemplateService(id, actorUid, isAdmin);
      archived.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao arquivar template") });
    }
  }

  return { archived, failed };
};

export const bulkDeleteReportTemplatesService = async (
  ids: string[],
  actorUid: string,
  isAdmin: boolean,
  hard = false,
): Promise<BulkReportTemplateActionResult> => {
  const deleted: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await deleteReportTemplateService(id, actorUid, isAdmin, hard);
      deleted.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao remover template") });
    }
  }

  return { deleted, failed };
};

export const ReportTemplateService = {
  createReportTemplateService,
  listReportTemplatesService,
  getReportTemplateByIdService,
  getVisibleReportTemplateService,
  updateReportTemplateService,
  setVisibilityService,
  archiveReportTemplateService,
  unarchiveReportTemplateService,
  incrementReportTemplateUsageService,
  registerReportTemplateUsageService,
  listRecentlyUsedReportTemplatesService,
  deleteReportTemplateService,
  duplicateReportTemplateService,
  bulkArchiveReportTemplatesService,
  bulkDeleteReportTemplatesService,
};
