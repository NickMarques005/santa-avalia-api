import { AppUserStatus } from "@app-types/user/user.types";
import { UserRoleType } from "../user/role.types";
import { WithDocument } from "./generic.model.types";

export interface IUserStaticPopups {
  welcome: {
    completedAt: Date | null;
  };
}

export interface IUser {
  uid: string;
  name: string;
  username: string;
  email: string;
  status: AppUserStatus;
  role: UserRoleType;
  isEmailVerified: boolean;
  avatar: string;
  avatarId?: string | null;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy?: string | null;
  isAnonymized: boolean;
  anonymizedAt: Date | null;
  staticPopups?: IUserStaticPopups;
}

export type UserDocument = WithDocument<IUser>
