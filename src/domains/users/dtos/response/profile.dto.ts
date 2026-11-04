import { EditProfileValues } from "@app-types/profile/profile.types";
import { UserRoleType } from "@app-types/user/role.types";
import { ProfileAbout } from "@app-types/profile/profile.types";


/**
 * Dados públicos expostos no perfil.
 */
export interface ResponsePublicProfileDto {
  name: string;
  username: string;
  avatar: string | null;
  /** O perfil é privado (vale para qualquer visitante, inclusive o dono). */
  isPrivate: boolean;
  /** Quem pede é o dono do perfil. */
  isOwner: boolean;
  /** Só para quem enxerga o perfil completo; `id` só para logado (precisa para convidar). */
  id?: string;
  role?: UserRoleType;
  createdAt?: Date;
  /** Só para quem enxerga o perfil completo; campos não preenchidos vêm como string vazia. */
  about?: ProfileAbout;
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