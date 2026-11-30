import { Types } from "mongoose";
import { FormVersionModel } from "../models/formVersion.model";
import { IFormVersion } from "@domains/formVersions/models/formVersion.model.types";

/** Cap de checkpoints por form — mesmo número do MAX_HISTORY_SIZE do undo/redo local do frontend. */
export const MAX_FORM_VERSIONS = 50;

export const createFormVersion = (
  payload: Partial<IFormVersion> & { formId: Types.ObjectId; createdBy?: Types.ObjectId | null },
) => FormVersionModel.create(payload);

export const countFormVersions = (formId: string) => FormVersionModel.countDocuments({ formId });

/** Lista paginada, sem `sections`/`settings`/`scoring` — corpo pesado só entra no detalhe. */
export const findFormVersionsPaged = (formId: string, skip: number, limit: number) =>
  FormVersionModel.find({ formId })
    .select("-sections -header -settings -scoring")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

export const findFormVersionById = (formId: string, versionId: string) =>
  FormVersionModel.findOne({ _id: versionId, formId }).lean();

/** Última versão criada pro form — corpo completo, usado pro debounce/dedupe de `createFormVersionService`. */
export const findLatestFormVersion = (formId: string) =>
  FormVersionModel.findOne({ formId }).sort({ createdAt: -1 }).lean();

/**
 * Checkpoints além do cap — corpo COMPLETO (não só `_id`), pra que o service
 * consiga extrair e decrementar os assets referenciados (AssetService) antes
 * de apagar. Não apaga nada aqui — ver `deleteFormVersionsByIds`.
 */
export const findExcessFormVersions = (formId: string, keep = MAX_FORM_VERSIONS) =>
  FormVersionModel.find({ formId })
    .sort({ createdAt: -1 })
    .skip(keep)
    .lean();

export const deleteFormVersionsByIds = (ids: Types.ObjectId[]) =>
  FormVersionModel.deleteMany({ _id: { $in: ids } });

/** Corpo COMPLETO de todas as versões — usado por `clearFormVersionsService` pra extrair e decrementar assets antes de apagar tudo. */
export const findAllFormVersions = (formId: string) => FormVersionModel.find({ formId }).lean();

export const deleteFormVersionById = (formId: string, versionId: string) =>
  FormVersionModel.deleteOne({ _id: versionId, formId });

export const deleteAllFormVersions = (formId: string) => FormVersionModel.deleteMany({ formId });

export const FormVersionRepository = {
  create: createFormVersion,
  count: countFormVersions,
  findPaged: findFormVersionsPaged,
  findById: findFormVersionById,
  findLatest: findLatestFormVersion,
  findAll: findAllFormVersions,
  findExcess: findExcessFormVersions,
  deleteByIds: deleteFormVersionsByIds,
  deleteById: deleteFormVersionById,
  deleteAll: deleteAllFormVersions,
};
