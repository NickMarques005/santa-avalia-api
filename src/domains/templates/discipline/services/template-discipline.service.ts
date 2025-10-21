import { NotFoundError } from "@utils/errors";
import { TemplateDisciplineRepository } from "../repositories/template-discipline.repository";
import { TemplateDisciplineDocument } from "@app-types/models/template.model.types";
import {
  TemplateDiscipline,
  TemplateType,
} from "@app-types/features/template/template.types";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { Types } from "mongoose";

type CreateOpts = {
  name: string;
  description?: string;
  templateType?: TemplateType;
  payloadSchema?: Record<string, any>;
  tags?: string[];
  metadata?: Record<string, any>;
  createdBy?: Types.ObjectId | null;
};

/**
 * Cria um template (validação mínima aqui; você pode adicionar Zod na camada do controller)
 */
export const createTemplateService = async (
  opts: CreateOpts
): Promise<TemplateDiscipline> => {
  const {
    name,
    templateType = "discipline",
    description = "",
    payloadSchema = {},
    tags = [],
    metadata = {},
    createdBy = null,
  } = opts;

  const exists = await TemplateDisciplineRepository.findTemplateByName(name);
  if (exists)
    throw { statusCode: 409, message: "Já existe um template com esse nome" };

  const payload: Partial<TemplateDisciplineDocument> = {
    name,
    description,
    templateType,
    payloadSchema,
    tags,
    version: 1,
    usageCount: 0,
    metadata,
    createdBy,
  };

  const createdDoc = await TemplateDisciplineRepository.createTemplate(payload);
  const created = formatEntityId<TemplateDiscipline>(createdDoc, {
    removeV: true,
    dateToIso: true,
    deep: false,
  });
  return created as TemplateDiscipline;
};

/**
 * Lista com paginação e filtros
 */
export const listTemplatesService = async ({
  search = "",
  templateType,
  tags,
  includeArchived = false,
  includeDeleted = false,
  page = 1,
  limit = 20,
}: {
  search?: string;
  templateType?: string | null;
  tags?: string[] | null;
  includeArchived?: boolean;
  includeDeleted?: boolean;
  page?: number;
  limit?: number;
}): Promise<{
  items: TemplateDiscipline[];
  total: number;
  page: number;
  limit: number;
}> => {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const safePage = Math.max(1, page);
  const skip = (safePage - 1) * safeLimit;

  const [itemsRaw, total] = await Promise.all([
    TemplateDisciplineRepository.findTemplatesPaged({
      search,
      templateType,
      tags,
      includeArchived,
      includeDeleted,
      skip,
      limit: safeLimit,
    }),
    TemplateDisciplineRepository.countTemplates({
      search,
      templateType,
      tags,
      includeArchived,
      includeDeleted,
    }),
  ]);

  // itemsRaw são lean plain objects; formatamos
  const items = (itemsRaw ?? []).map(
    (d) =>
      formatEntityId<TemplateDiscipline>(d, {
        removeV: true,
        dateToIso: true,
        deep: false,
      }) as TemplateDiscipline
  );

  return { items, total, page: safePage, limit: safeLimit };
};

/**
 * Get by id
 */
export const getTemplateByIdService = async (
  id: string
): Promise<TemplateDiscipline> => {
  // usa versão lean para evitar Document overhead
  const tplDoc = await TemplateDisciplineRepository.findTemplateByIdLean(id);
  if (!tplDoc) throw new NotFoundError("Template não encontrado");
  const tpl = formatEntityId<TemplateDiscipline>(tplDoc, {
    removeV: true,
    dateToIso: true,
    deep: false,
  }) as TemplateDiscipline;
  return tpl;
};

/**
 * Update template
 */
export const updateTemplateService = async (
  id: string,
  updates: Partial<TemplateDisciplineDocument>,
  updatedBy?: string
): Promise<TemplateDiscipline> => {
  // converte updatedBy para ObjectId
  const updatedByOid =
    updatedBy && Types.ObjectId.isValid(String(updatedBy))
      ? new Types.ObjectId(String(updatedBy))
      : null;

  const updatedDoc = await TemplateDisciplineRepository.updateTemplateById(id, {
    ...updates,
    updatedBy: updatedByOid,
  });
  if (!updatedDoc) throw new NotFoundError("Template não encontrado");

  return formatEntityId<TemplateDiscipline>(updatedDoc, {
    removeV: true,
    dateToIso: true,
    deep: false,
  }) as TemplateDiscipline;
};

/**
 * incrementUsageService (quando usuário aplica/usa o template)
 */
export const incrementUsageService = async (
  id: string
): Promise<TemplateDiscipline> => {
  const tplDoc = await TemplateDisciplineRepository.incrementUsage(id);
  if (!tplDoc) throw new NotFoundError("Template não encontrado");
  const tpl = formatEntityId<TemplateDiscipline>(tplDoc, {
    removeV: true,
    dateToIso: true,
    deep: false,
  }) as TemplateDiscipline;
  return tpl;
};

/**
 * Archive / Unarchive
 */
export const archiveTemplateService = async (
  id: string,
  archivedBy?: string,
  reason?: string
): Promise<TemplateDiscipline> => {
  const tplDoc = await TemplateDisciplineRepository.archiveTemplateById(
    id,
    archivedBy,
    reason
  );
  if (!tplDoc) throw new NotFoundError("Template não encontrado");
  return formatEntityId<TemplateDiscipline>(tplDoc, {
    removeV: true,
    dateToIso: true,
    deep: false,
  }) as TemplateDiscipline;
};

export const unarchiveTemplateService = async (
  id: string
): Promise<TemplateDiscipline> => {
  const tplDoc = await TemplateDisciplineRepository.unarchiveTemplateById(id);
  if (!tplDoc) throw new NotFoundError("Template não encontrado");
  return formatEntityId<TemplateDiscipline>(tplDoc, {
    removeV: true,
    dateToIso: true,
    deep: false,
  }) as TemplateDiscipline;
};

/**
 * Soft / Hard delete
 */
export const deleteTemplateService = async (
  id: string,
  deletedBy?: string,
  hard = false
): Promise<TemplateDiscipline | null> => {
  if (hard) {
    const tplDoc = await TemplateDisciplineRepository.hardDeleteTemplateById(
      id
    );
    if (!tplDoc) throw new NotFoundError("Template não encontrado");
    return formatEntityId<TemplateDiscipline>(tplDoc, {
      removeV: true,
      dateToIso: true,
      deep: false,
    }) as TemplateDiscipline;
  }
  const tplDoc = await TemplateDisciplineRepository.softDeleteTemplateById(
    id,
    deletedBy
  );
  if (!tplDoc) throw new NotFoundError("Template não encontrado");
  return formatEntityId<TemplateDiscipline>(tplDoc, {
    removeV: true,
    dateToIso: true,
    deep: false,
  }) as TemplateDiscipline;
};

export const TemplateDisciplineService = {
  createTemplateService,
  listTemplatesService,
  getTemplateByIdService,
  updateTemplateService,
  incrementUsageService,
  archiveTemplateService,
  unarchiveTemplateService,
  deleteTemplateService,
};
