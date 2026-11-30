import { FilterQuery, Types } from "mongoose";
import { FormDocument } from "@domains/forms/models/form.model.types";
import { NotFoundError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { escapeRegex } from "@domains/users/helpers/format.helper";
import { findUsersByIdsLean } from "@domains/users/repositories/user.repository";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { FormRepository } from "../repositories/form.repository";
import { FormBinRepository, type FormBinSort } from "../repositories/formBin.repository";
import { purgeForms } from "./formPurge.service";
import { fmt, notifyFormChange } from "./form.service";
import {
  FORM_TRASH_EXPIRING_SOON_DAYS,
  FORM_TRASH_MAX_PAGE_LIMIT,
  FORM_TRASH_PURGE_BATCH,
} from "../constants/formTrash.constants";

// De quem é a lixeira: a biblioteca do usuário (só forms individuais dele) ou a de um evento.
export type FormBinScope = { type: "library"; uid: string } | { type: "event"; eventId: string; uid: string };

export interface FormBinItem {
  id: string;
  title: string;
  description: string;
  type: "single" | "event";
  status: string;
  eventId: string | null;
  themeColor: string | null;
  formSnapshotUrl: string | null;
  deletedAt: string | null;
  deletedBy: { id: string; name: string } | null;
  // null = excluído antes da lixeira existir e ainda sem prazo (ver migrate_form_trash_expiry)
  trashExpiresAt: string | null;
}

export interface FormBinListResult {
  items: FormBinItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: { count: number; expiringSoonCount: number };
}

export interface ListFormBinQuery {
  search?: string;
  sort?: FormBinSort;
  page?: number;
  limit?: number;
}

const BIN_SORTS: FormBinSort[] = ["recent", "oldest", "expiring", "title"];

const buildScopeFilter = async (scope: FormBinScope): Promise<FilterQuery<FormDocument>> => {
  if (scope.type === "event") {
    return { isDeleted: true, type: "event", eventId: new Types.ObjectId(scope.eventId) };
  }
  const ownerOid = await resolveUserObjectId(scope.uid);
  // Sem usuário resolvido não há lixeira: filtro que nunca casa
  return { isDeleted: true, type: "single", ownerId: ownerOid ?? new Types.ObjectId() };
};

const toBinItems = async (docs: any[]): Promise<FormBinItem[]> => {
  if (docs.length === 0) return [];
  const deleterIds = Array.from(new Set(docs.map((d) => d.deletedBy).filter(Boolean).map(String)));
  const deleters = await findUsersByIdsLean(deleterIds);

  return docs.map((doc) => {
    const deleter = doc.deletedBy ? deleters.get(String(doc.deletedBy)) : undefined;
    return {
      id: String(doc._id),
      title: doc.title,
      description: doc.description ?? "",
      type: doc.type,
      status: doc.status,
      eventId: doc.eventId ? String(doc.eventId) : null,
      themeColor: doc.theme?.color ?? null,
      formSnapshotUrl: withFormSnapshotUrl(doc).formSnapshotUrl,
      deletedAt: doc.deletedAt ? new Date(doc.deletedAt).toISOString() : null,
      deletedBy: deleter ? { id: String(doc.deletedBy), name: deleter.name } : null,
      trashExpiresAt: doc.trashExpiresAt ? new Date(doc.trashExpiresAt).toISOString() : null,
    };
  });
};

const listFormBin = async (scope: FormBinScope, query: ListFormBinQuery): Promise<FormBinListResult> => {
  const baseFilter = await buildScopeFilter(scope);
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(Math.max(1, query.limit ?? 12), FORM_TRASH_MAX_PAGE_LIMIT);
  const sort = BIN_SORTS.includes(query.sort as FormBinSort) ? (query.sort as FormBinSort) : "recent";
  const search = query.search?.trim();
  const filter = search ? { ...baseFilter, title: new RegExp(escapeRegex(search), "i") } : baseFilter;
  const soonDate = new Date(Date.now() + FORM_TRASH_EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000);

  const [docs, total, stats] = await Promise.all([
    FormBinRepository.findTrashed(filter, (page - 1) * limit, limit, sort),
    FormBinRepository.countTrashed(filter),
    // Stats da lixeira inteira, independentes da busca
    FormBinRepository.getStats(baseFilter, soonDate),
  ]);

  return { items: await toBinItems(docs), total, page, limit, totalPages: Math.ceil(total / limit), stats };
};

// Avisa as telas abertas do evento (socket) e grava 1 atividade resumindo a operação.
const announceEventBinChange = async (
  scope: FormBinScope,
  ids: string[],
  titles: Map<string, string>,
  action: "restored" | "purged",
) => {
  if (scope.type !== "event" || ids.length === 0) return;

  if (action === "restored") {
    await Promise.all(
      ids.map(async (id) => {
        const doc = await FormRepository.findById(id);
        if (doc) await notifyFormChange(fmt(doc), scope.uid, "form_restored", "form-restored", "", { skipActivity: true });
      }),
    );
  }

  const verb = action === "restored" ? "restaurado da lixeira" : "excluído definitivamente";
  const message =
    ids.length === 1
      ? `Formulário ${bold(titles.get(ids[0]) ?? "sem título")} foi ${verb}.`
      : `${ids.length} formulários foram ${action === "restored" ? "restaurados da lixeira" : "excluídos definitivamente"}.`;
  await recordBulkActivity(scope.eventId, scope.uid, action === "restored" ? "form-restored" : "form-deleted", "form", message);
};

const restoreFromBin = async (scope: FormBinScope, ids?: string[]) => {
  const filter = await buildScopeFilter(scope);
  const found = await FormBinRepository.findForPurge(filter, ids);
  const foundIds = found.map((f) => String(f._id));
  if (foundIds.length > 0) await FormBinRepository.restore(filter, foundIds);

  await announceEventBinChange(scope, foundIds, new Map(found.map((f) => [String(f._id), f.title as string])), "restored");
  const foundSet = new Set(foundIds);
  return { restoredCount: foundIds.length, notFoundIds: (ids ?? []).filter((id) => !foundSet.has(id)) };
};

const restoreOne = async (scope: FormBinScope, id: string) => {
  const { restoredCount } = await restoreFromBin(scope, [id]);
  if (restoredCount === 0) throw new NotFoundError("Formulário não encontrado na lixeira.");
};

const permanentDelete = async (scope: FormBinScope, ids: string[]) => {
  const filter = await buildScopeFilter(scope);
  const found = await FormBinRepository.findForPurge(filter, ids);
  const deletedCount = await purgeForms(found);

  await announceEventBinChange(
    scope,
    found.map((f) => String(f._id)),
    new Map(found.map((f) => [String(f._id), f.title as string])),
    "purged",
  );
  const foundSet = new Set(found.map((f) => String(f._id)));
  return { deletedCount, notFoundIds: ids.filter((id) => !foundSet.has(id)) };
};

const permanentDeleteOne = async (scope: FormBinScope, id: string) => {
  const { deletedCount, notFoundIds } = await permanentDelete(scope, [id]);
  if (notFoundIds.length > 0) throw new NotFoundError("Formulário não encontrado na lixeira.");
  return { deletedCount };
};

/** Esvazia em blocos (cada form libera assets e versões, então não carrega tudo de uma vez). */
const emptyBin = async (scope: FormBinScope) => {
  const filter = await buildScopeFilter(scope);
  let deletedCount = 0;
  for (;;) {
    const batch = await FormBinRepository.findBatchForPurge(filter, FORM_TRASH_PURGE_BATCH);
    if (batch.length === 0) break;
    const deleted = await purgeForms(batch);
    deletedCount += deleted;
    // Sem progresso = não repetir o mesmo lote para sempre
    if (deleted === 0) break;
  }

  if (scope.type === "event" && deletedCount > 0) {
    await recordBulkActivity(scope.eventId, scope.uid, "form-deleted", "form", "A lixeira de formulários foi esvaziada.");
  }
  return { deletedCount };
};

export const FormBinService = {
  list: listFormBin,
  restoreOne,
  restoreMany: (scope: FormBinScope, ids: string[]) => restoreFromBin(scope, ids),
  restoreAll: async (scope: FormBinScope) => {
    const { restoredCount } = await restoreFromBin(scope);
    return { restoredCount };
  },
  permanentDeleteOne,
  permanentDeleteMany: permanentDelete,
  emptyBin,
};
