import {
  findCollaboratorsMatchingLean,
  countCollaboratorsMatching,
  findSuggestedCollaboratorsLean,
} from "../repositories/user.repository";
import { AppUser } from "@app-types/user/user.types";

type ListOpts = {
  search?: string;
  page?: number;
  limit?: number;
  excludeUid?: string;
};

type ListResult = {
  users: AppUser[];
  total: number;
  page: number;
  limit: number;
};

const listCollaborators = async ({
  search = "",
  page = 1,
  limit = 10,
  excludeUid = "",
}: ListOpts): Promise<ListResult> => {
  const skip = (page - 1) * limit;
  const [users, total] = await Promise.all([
    findCollaboratorsMatchingLean({ search, skip, limit, excludeUid }),
    countCollaboratorsMatching({ search, excludeUid }),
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

export const collaboratorService = {
  listCollaborators,
  getSuggestedCollaborators,
};
