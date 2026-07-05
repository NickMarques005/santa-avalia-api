import { AppUserStatus } from "@app-types/user/user.types";
import { UserRoleType } from "@app-types/user/role.types";

export type FindAdminUsersOpts = {
  search?: string;
  skip?: number;
  limit?: number;
  status?: AppUserStatus | "all";
};

export type CreateUserPayload = {
  name: string;
  username: string;
  email: string;
  role: UserRoleType;
  /** Se true, cria usuário já como active sem precisar de verificação de email */
  skipVerification?: boolean;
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