import { ProviderType } from "@app-types/provider/provider.types";
import { UserRoleType } from "./role.types";
import { ProfileAbout } from "@app-types/profile/profile.types";

export type AppUserStatus =
  | "awaiting_approval"   // Conta aguarda aprovação de admin (externa em cargo com aprovação exigida — accessPolicy)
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
  isProfilePrivate?: boolean;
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

export interface LegalAcceptanceData {
  termsVersion: string | null;
  privacyVersion: string | null;
  acceptedAt: Date | null;
}

export interface StoredUserData extends UserData {
  _id: string;
  staticPopups?: StaticPopupsData;
  legal?: LegalAcceptanceData;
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
  isProfilePrivate?: boolean;
  about?: Partial<ProfileAbout>;
  avatar?: string;
  avatarId?: string | null;
  isDeleted?: boolean;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
  staticPopups?: StaticPopupsData;
  legal?: LegalAcceptanceData;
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
