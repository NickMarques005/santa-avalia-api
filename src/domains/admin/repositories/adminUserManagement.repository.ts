import { Types } from "mongoose";
import { UserModel } from "@domains/users/models/user.model";
import {
  FindAdminUsersOpts,
  UpdateUserPayload,
} from "../types/adminUserManagement.local.types";
import { CreateUserPayload } from "../types/adminUserManagement.local.types";
import { AppUserStatus } from "@app-types/user/user.types";
import { escapeRegex } from "@domains/users/helpers/format.helpers";

// ─────────────────────────────────────────
//  Helpers de query internos
// ─────────────────────────────────────────

const buildUserSearchQuery = (
  search?: string,
  status?: AppUserStatus | "all",
  isEmailVerified?: boolean,
) => {
  const query: Record<string, any> = { isDeleted: false };

  if (status && status !== "all") {
    query.status = status;
  }

  if (isEmailVerified !== undefined) {
    query.isEmailVerified = isEmailVerified;
  }

  if (search && search.trim().length > 0) {
    const escaped = escapeRegex(search.trim());
    const regex = new RegExp(escaped, "i"); // contains, não startsWith, para admin ter mais abrangência
    query.$or = [{ username: regex }, { name: regex }, { email: regex }];
  }

  return query;
};

// ─────────────────────────────────────────
//  Listagem e contagem
// ─────────────────────────────────────────

export const findAdminUsers = async ({
  search = "",
  skip = 0,
  limit = 10,
  status,
  isEmailVerified,
}: FindAdminUsersOpts) => {
  const query = buildUserSearchQuery(search, status, isEmailVerified);

  return UserModel.find(query)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countAdminUsers = async ({
  search = "",
  status,
  isEmailVerified,
}: Pick<
  FindAdminUsersOpts,
  "search" | "status" | "isEmailVerified"
>): Promise<number> => {
  const query = buildUserSearchQuery(search, status, isEmailVerified);
  return UserModel.countDocuments(query).exec();
};

// ─────────────────────────────────────────
//  Busca individual
// ─────────────────────────────────────────

/** Busca por _id do mongo — usado nas rotas /:id */
export const findAdminUserById = async (id: string) =>
  UserModel.findOne({ _id: id, isDeleted: false }).lean();

export const findAdminUserByEmail = async (email: string) =>
  UserModel.findOne({ email, isDeleted: false }).lean();

export const findAdminUserByUsername = async (username: string) =>
  UserModel.findOne({ username, isDeleted: false }).lean();

// ─────────────────────────────────────────
//  Criação
// ─────────────────────────────────────────

export const createAdminUser = async (
  data: CreateUserPayload & {
    uid: string;
    status: AppUserStatus;
    isEmailVerified: boolean;
    requiresPasswordSetup: boolean;
  },
) => {
  const user = new UserModel(data);
  return user.save();
};

// ─────────────────────────────────────────
//  Atualização
// ─────────────────────────────────────────

export const updateAdminUserById = async (
  id: string,
  updates: UpdateUserPayload,
) =>
  UserModel.findOneAndUpdate(
    { _id: id, isDeleted: false },
    { $set: updates },
    { new: true },
  ).lean();

// ─────────────────────────────────────────
//  Soft delete (move para lixeira)
// ─────────────────────────────────────────

export const softDeleteAdminUserById = async (id: string, deletedBy?: Types.ObjectId | null) =>
  UserModel.findOneAndUpdate(
    { _id: id, isDeleted: false },
    {
      $set: {
        isDeleted: true,
        status: "inactive",
        deletedAt: new Date(),
        deletedBy: deletedBy ?? null,
      },
    },
    { new: true },
  ).lean();

export const getUserManagementStats = async () => {
  const base = { isDeleted: false };

  const [totalUsers, activeUsers, pendingUsers] = await Promise.all([
    UserModel.countDocuments(base).exec(),
    UserModel.countDocuments({ ...base, status: "active" }).exec(),
    UserModel.countDocuments({ ...base, status: "awaiting_approval" }).exec(),
  ]);

  return { totalUsers, activeUsers, pendingUsers };
};

export const findAdminUsersByIds = async (ids: string[]) =>
  UserModel.find({ _id: { $in: ids }, isDeleted: false })
    .select("_id uid name email")
    .lean();

export const softDeleteAdminUsersByIds = async (ids: string[], deletedBy?: Types.ObjectId | null) =>
  UserModel.updateMany(
    { _id: { $in: ids }, isDeleted: false },
    {
      $set: {
        isDeleted: true,
        status: "inactive",
        deletedAt: new Date(),
        deletedBy: deletedBy ?? null,
      },
    },
  );
