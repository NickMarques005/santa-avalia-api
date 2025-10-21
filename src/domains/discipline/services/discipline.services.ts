import { IDiscipline } from "@app-types/models/discipline.model";
import {
  DisciplineRepository,
} from "../repositories/discipline.repository";
import { NotFoundError } from "@utils/errors";
import { TemplateDisciplineModel } from "@domains/templates/discipline/models/template-discipline.model";

type CreateOpts = {
  name: string;
  description?: string;
  eventId?: string | null;
  templateId?: string | null;
  createdBy?: string | null;
  isTemplate?: boolean;
};

type ListOpts = {
  search?: string;
  eventId?: string | null;
  page?: number;
  limit?: number;
};

type ListResult = {
  items: any[];
  total: number;
  page: number;
  limit: number;
};

/**
 * Cria disciplina.
 * - Evita duplicidade por (eventId + name) usando findByNameAndEvent.
 * - Se templateId informado, cria um snapshot resumido e (opcional) incrementa usageCount no template.
 */
export const createDisciplineService = async (opts: CreateOpts) => {
  const { name, eventId = null, templateId, createdBy = null, description = "", isTemplate = false } = opts;

  const existing = await DisciplineRepository.findByNameAndEvent(name, eventId || undefined);
  if (existing) {
    throw { statusCode: 409, message: "Disciplina com esse nome já existe para o evento." };
  }

  const payload: Partial<IDiscipline> & { createdBy?: string | null } = {
    name,
    description,
    eventId: eventId || null,
    isTemplate,
    createdBy,
  };

  if (templateId) {
    // tenta buscar template para criar snapshot e incrementar usage (não é crítico se não achar)
    const tpl = await TemplateDisciplineModel.findById(templateId).lean();
    if (tpl) {
      payload.templateId = templateId;
      payload.templateVersion = tpl.version || 1;
      payload.templateSnapshot = {
        id: tpl._id?.toString?.(),
        name: tpl.name,
        version: tpl.version,
        // não copiamos schema inteiro por padrão
      };
    } else {
      // se templateId inválido, registra mas não falha
      payload.templateId = templateId;
    }
  }

  const created = await DisciplineRepository.create(payload);
  return created;
};

/**
 * Lista com paginação
 */
export const listDisciplinesService = async ({ search = "", eventId = null, page = 1, limit = 10 }: ListOpts): Promise<ListResult> => {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    DisciplineRepository.findPaged({ search, eventId, skip, limit }),
    DisciplineRepository.count({ search, eventId }),
  ]);
  return { items, total, page, limit };
};

/**
 * Recupera disciplina por id
 */
export const getDisciplineByIdService = async (id: string) => {
  const found = await DisciplineRepository.findById(id);
  if (!found) throw new NotFoundError("Disciplina não encontrada");
  return found;
};

/**
 * Atualiza disciplina
 */
export const updateDisciplineService = async (id: string, updates: Partial<IDiscipline>, updatedBy?: string) => {
  const updated = await DisciplineRepository.updateById(id, { ...updates, updatedBy });
  if (!updated) throw new NotFoundError("Disciplina não encontrada");
  return updated;
};

/**
 * Remove (soft-delete por padrão)
 */
export const deleteDisciplineService = async (id: string, deletedBy?: string, hard = false) => {
  if (hard) return DisciplineRepository.hardDeleteById(id);
  const deleted = await DisciplineRepository.softDeleteById(id, deletedBy);
  if (!deleted) throw new NotFoundError("Disciplina não encontrada");
  return deleted;
};

export const DisciplineService = {
  createDisciplineService,
  listDisciplinesService,
  getDisciplineByIdService,
  updateDisciplineService,
  deleteDisciplineService,
};
