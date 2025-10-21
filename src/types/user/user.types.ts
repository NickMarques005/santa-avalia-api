import { UserRoleType } from "./role.types";

export interface UserData {
  uid: string;
  name: string;
  username: string;
  email: string;
  role: UserRoleType;
  isEmailVerified?: boolean;
  avatar?: string;
  avatarId?: string | null;
  isDeleted?: boolean;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface StoredUserData extends UserData {
  _id: string;
}

export interface FormattedUserData {
  id: string;
  uid: string;
  name: string;
  username: string;
  email: string;
  role: UserRoleType;
  isEmailVerified?: boolean;
  avatar?: string;
  avatarId?: string | null;
  isDeleted?: boolean;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}


export interface AppUser {
    id: string;
    username: string;
    email: string;
    name: string;
    avatar?: string;
    role: UserRoleType;
    recentEvents?: string[];
}
