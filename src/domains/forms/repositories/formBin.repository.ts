import { FilterQuery, Types } from "mongoose";
import { FormDocument } from "@domains/forms/models/form.model.types";
import { FormModel } from "../models/form.model";

// Campos da listagem (cards da lixeira) — sem seções inteiras.
const LIST_SELECT =
  "_id title description type status eventId ownerId theme formSnapshot deletedAt deletedBy trashExpiresAt createdAt updatedAt";

// O que a purga precisa para liberar assets: conteúdo do form, do rascunho de revisão e o snapshot.
const PURGE_SELECT = "_id type eventId title sections header formSnapshot +revisionDraft";

export type FormBinSort = "recent" | "oldest" | "expiring" | "title";

const SORTS: Record<FormBinSort, Record<string, 1 | -1>> = {
  recent: { deletedAt: -1, _id: -1 },
  oldest: { deletedAt: 1, _id: 1 },
  expiring: { trashExpiresAt: 1, _id: 1 },
  title: { title: 1, _id: 1 },
};

export const findTrashedForms = (filter: FilterQuery<FormDocument>, skip: number, limit: number, sort: FormBinSort) =>
  FormModel.find(filter).select(LIST_SELECT).sort(SORTS[sort]).skip(skip).limit(limit).lean().exec();

export const countTrashedForms = (filter: FilterQuery<FormDocument>) => FormModel.countDocuments(filter).exec();

/** Total na lixeira e quantos vencem até `soonDate`. */
export const getTrashedFormStats = async (filter: FilterQuery<FormDocument>, soonDate: Date) => {
  const [count, expiringSoonCount] = await Promise.all([
    FormModel.countDocuments(filter).exec(),
    FormModel.countDocuments({ ...filter, trashExpiresAt: { $ne: null, $lte: soonDate } }).exec(),
  ]);
  return { count, expiringSoonCount };
};

export const findTrashedFormsForPurge = (filter: FilterQuery<FormDocument>, ids?: string[]) =>
  FormModel.find(ids ? { ...filter, _id: { $in: ids.filter((id) => Types.ObjectId.isValid(id)) } } : filter)
    .select(PURGE_SELECT)
    .lean()
    .exec();

export const findTrashedFormsBatchForPurge = (filter: FilterQuery<FormDocument>, limit: number) =>
  FormModel.find(filter).select(PURGE_SELECT).limit(limit).lean().exec();

/** Volta como rascunho, sem publicação (os vínculos foram desfeitos ao ir para a lixeira). */
export const restoreTrashedForms = (filter: FilterQuery<FormDocument>, ids?: string[]) =>
  FormModel.updateMany(ids ? { ...filter, _id: { $in: ids.filter((id) => Types.ObjectId.isValid(id)) } } : filter, {
    $set: {
      isDeleted: false,
      deletedAt: null,
      deletedBy: null,
      trashExpiresAt: null,
      status: "draft",
      isPublished: false,
      publishedBy: null,
    },
  }).exec();

// Só a purga chama (depois de liberar assets e versões); quem decide o que pode ser apagado é o chamador.
export const deleteFormDocumentsByIds = (ids: Array<string | Types.ObjectId>) =>
  FormModel.deleteMany({ _id: { $in: ids } }).exec();

export const findFormForPurgeById = (id: string) => FormModel.findById(id).select(PURGE_SELECT).lean().exec();

export const FormBinRepository = {
  findTrashed: findTrashedForms,
  countTrashed: countTrashedForms,
  getStats: getTrashedFormStats,
  findForPurge: findTrashedFormsForPurge,
  findBatchForPurge: findTrashedFormsBatchForPurge,
  restore: restoreTrashedForms,
  deleteDocuments: deleteFormDocumentsByIds,
  findForPurgeById: findFormForPurgeById,
};
