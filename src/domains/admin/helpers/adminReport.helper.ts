import { fmt as formatReport } from "@domains/reports/services/reportStatus.service";
import { REPORT_STUCK_AFTER_MS, REPORT_TRASH_RETENTION_MS } from "@domains/reports/constants/reportTrash.constants";
import { findUsersByIdsLean } from "@domains/users/repositories/user.repository";
import { UserModel } from "@domains/users/models/user.model";
import { countActiveSharesByReport } from "../repositories/adminReportManagement.repository";
import type { AdminReportItemResponseDto, BinReportItemResponseDto } from "../dtos/response/adminReport.dto";

const unique = (values: unknown[]): string[] => Array.from(new Set(values.filter(Boolean).map(String)));

const isStuck = (doc: any, now: number) =>
  (doc.status === "requested" || doc.status === "generating") &&
  !!doc.updatedAt &&
  new Date(doc.updatedAt).getTime() < now - REPORT_STUCK_AFTER_MS;

/** Ids de usuários cujo nome/username contém o termo — a busca da tela também acha relatórios pelo autor. */
export const findUserIdsBySearch = async (search?: string): Promise<string[]> => {
  const term = search?.trim();
  if (!term) return [];
  const regex = { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  const users = await UserModel.find({ $or: [{ name: regex }, { username: regex }] })
    .select("_id")
    .limit(50)
    .lean()
    .exec();
  return users.map((u: any) => String(u._id));
};

/** Docs `lean` do Mongo → itens do painel. 1 query de usuários + 1 de links para a página inteira. */
export const mapToAdminReportItems = async (docs: any[]): Promise<AdminReportItemResponseDto[]> => {
  if (docs.length === 0) return [];

  const [creators, shareCounts] = await Promise.all([
    findUsersByIdsLean(unique(docs.map((d) => d.createdBy))),
    countActiveSharesByReport(docs.map((d) => d._id)),
  ]);
  const now = Date.now();

  return docs.map((doc) => {
    const creator = creators.get(String(doc.createdBy));
    return {
      ...formatReport(doc),
      createdByName: creator?.name ?? null,
      createdByAvatar: creator?.avatar || null,
      activeShareCount: shareCounts.get(String(doc._id)) ?? 0,
      isStuck: isStuck(doc, now),
    };
  });
};

export const mapToBinReportItems = async (docs: any[]): Promise<BinReportItemResponseDto[]> => {
  if (docs.length === 0) return [];

  const [items, deleters] = await Promise.all([
    mapToAdminReportItems(docs),
    findUsersByIdsLean(unique(docs.map((d) => d.deletedBy))),
  ]);

  return items.map((item, index) => {
    const doc = docs[index];
    const deletedAt = new Date(doc.deletedAt);
    return {
      ...item,
      deletedAt: deletedAt.toISOString(),
      deletedBy: doc.deletedBy ? String(doc.deletedBy) : null,
      deletedByName: deleters.get(String(doc.deletedBy))?.name ?? null,
      purgeAt: new Date(deletedAt.getTime() + REPORT_TRASH_RETENTION_MS).toISOString(),
    };
  });
};
