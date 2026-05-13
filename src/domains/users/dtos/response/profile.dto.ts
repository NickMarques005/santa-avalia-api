import { EditProfileValues } from "@app-types/profile/profile.types";
import { UserRoleType } from "@app-types/user/role.types";


/**
 * Dados públicos expostos no perfil.
 */
export interface ResponsePublicProfileDto {
  name: string;
  username: string;
  avatar: string | null;
  createdAt?: Date;
  role: UserRoleType;
}

/**
 * Dados internos do perfil (admin ou owner visualizando).
 */
export interface ResponseInternalProfileDto extends ResponsePublicProfileDto {
  isDeleted: boolean;
  deletedAt: Date | null;
}

/**
 * Dados recebidos no update de perfil via PUT.
 */
export type ResponseUpdateProfileDto = Partial<EditProfileValues>;

/**
 * Retorno da exclusão de avatar.
 */
export type ResponseDeleteProfilePictureDto = Pick<EditProfileValues, "avatar" | "avatarId">;