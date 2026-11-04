import {
  findCollaboratorsMatchingLean,
  countCollaboratorsMatching,
  findSuggestedCollaboratorsLean,
} from "../repositories/user.repository";
import { findRecentCollaboratorsLean } from "../repositories/recentCollaborators.repository";
import { CompactAppUser } from "@app-types/user/user.types";

type ListOpts = {
  search?: string;
  page?: number;
  limit?: number;
  excludeUid?: string;
  // Ids de usuários já membros do evento pro qual a busca serve (ver
  // collaborator.controller.ts) — tirados do resultado, não faz sentido
  // sugerir re-adicionar quem já participa.
  excludeUserIds?: string[];
};

type ListResult = {
  users: CompactAppUser[];
  total: number;
  page: number;
  limit: number;
};

const listCollaborators = async ({
  search = "",
  page = 1,
  limit = 10,
  excludeUid = "",
  excludeUserIds = [],
}: ListOpts): Promise<ListResult> => {
  const skip = (page - 1) * limit;
  const [users, total] = await Promise.all([
    findCollaboratorsMatchingLean({ search, skip, limit, excludeUid, excludeUserIds }),
    countCollaboratorsMatching({ search, excludeUid, excludeUserIds }),
  ]);
  return { users, total, page, limit };
};

const getSuggestedCollaborators = async ({
  excludeUid = "",
  page = 1,
  limit = 10,
}: {
  excludeUid?: string;
  page?: number;
  limit?: number;
}): Promise<ListResult> => {
  const skip = (page - 1) * limit;
  const users = await findSuggestedCollaboratorsLean({
    excludeUid,
    skip,
    limit,
  });
  // fallback para total: conta geral
  const total =
    users.length < limit && page === 1
      ? users.length
      : await countCollaboratorsMatching({ excludeUid });
  return { users, total, page, limit };
};

const getRecentCollaborators = (opts: { limit: number; viewerUid?: string }) => findRecentCollaboratorsLean(opts);

export const collaboratorService = {
  getRecentCollaborators,
  listCollaborators,
  getSuggestedCollaborators,
};
