import { AppUserStatus } from "@app-types/user/user.types";
import { UserRoleType } from "../../../types/user/role.types";
import { WithDocument } from "../../../types/mongoose/withDocument.types";
import { ProfileAbout } from "@app-types/profile/profile.types";

export interface IUserStaticPopups {
  welcome: {
    completedAt: Date | null;
  };
}

export interface IUserLegal {
  termsVersion: string | null;
  privacyVersion: string | null;
  acceptedAt: Date | null;
}

export interface IUser {
  uid: string;
  name: string;
  username: string;
  email: string;
  status: AppUserStatus;
  role: UserRoleType;
  isEmailVerified: boolean;
  isProfilePrivate?: boolean;
  /** "Sobre" público do perfil (bio, instituição, cargo, links). */
  about?: Partial<ProfileAbout>;
  avatar: string;
  avatarId?: string | null;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy?: string | null;
  isAnonymized: boolean;
  anonymizedAt: Date | null;
  staticPopups?: IUserStaticPopups;
  legal?: IUserLegal;
  /** true quando a conta foi criada pelo admin e o usuário ainda não definiu sua senha real */
  requiresPasswordSetup?: boolean;
}

export type UserDocument = WithDocument<IUser>
