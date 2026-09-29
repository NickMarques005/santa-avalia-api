import { ProviderType } from "@app-types/provider/provider.types";
import { UserRoleType } from "./role.types";

export type AppUserStatus =
  | "awaiting_approval"   // Conta aguarda aprovação de admin (usuários sem email @unisanta.br)
  | "active"              // Conta ativa
  | "inactive";           // Conta inativa (desligada por admin)

export interface StaticPopupsData {
  welcome: {
    completedAt: Date | null;
  };
}

export interface UserData {
  uid: string;
  name: string;
  username: string;
  email: string;
  role: UserRoleType;
  isEmailVerified?: boolean;
  status: AppUserStatus;
  /** true quando a conta foi criada pelo admin e o usuário ainda não definiu sua senha real */
  requiresPasswordSetup?: boolean;
  avatar?: string;
  avatarId?: string | null;
  isDeleted?: boolean;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface StoredUserData extends UserData {
  _id: string;
  staticPopups?: StaticPopupsData;
}

export interface FormattedUserData {
  id: string;
  uid: string;
  name: string;
  username: string;
  email: string;
  status: AppUserStatus;
  role: UserRoleType;
  isEmailVerified?: boolean;
  avatar?: string;
  avatarId?: string | null;
  isDeleted?: boolean;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
  staticPopups?: StaticPopupsData;
}


export interface AppUser {
  id: string;
  uid?: string; // mantido pois o admin precisa (usado em operações Firebase futuras)
  username: string;
  email: string;
  name: string;
  avatar?: string;
  role: UserRoleType;
  status?: AppUserStatus;
  isEmailVerified?: boolean;
  providers?: ProviderType[];
  recentEvents?: string[];
  createdAt?: Date;
  updatedAt?: Date;
  deletedAt?: Date | null;
}

export interface CompactAppUser {
  id: string;
  username?: string;
  name: string;
  avatar?: string;
  role: UserRoleType;
}
