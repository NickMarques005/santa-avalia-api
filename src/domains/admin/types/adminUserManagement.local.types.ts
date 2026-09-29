import { AppUserStatus } from "@app-types/user/user.types";
import { UserRoleType } from "@app-types/user/role.types";

export type FindAdminUsersOpts = {
  search?: string;
  skip?: number;
  limit?: number;
  status?: AppUserStatus | "all";
  isEmailVerified?: boolean;
};

export type CreateUserPayload = {
  name: string;
  username: string;
  email: string;
  role: UserRoleType;
};

export type UpdateUserPayload = {
  name?: string;
  role?: UserRoleType;
  status?: AppUserStatus;
};

export type FindBinUsersOpts = {
  search?: string;
  skip?: number;
  limit?: number;
};