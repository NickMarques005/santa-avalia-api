import {
  BadRequestError,
  InternalServerError,
  NotFoundError,
} from "@utils/errors";
import {
  findUserByUid,
  findUserByUsernameLean,
  updateUserByUidLean,
} from "@domains/users/repositories/user.repository";
import { EditProfileValues } from "@app-types/profile/profile.types";
import { extractUpdatedFields } from "@utils/helpers/extract/extractUpdatedFields";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { recordUserActivity } from "@domains/activities/services/userActivity.service";
import {
  ResponseDeleteProfilePictureDto,
  ResponsePublicProfileDto,
  ResponseUpdateProfileDto,
} from "../dtos/response/profile.dto";

export const profileService = {
  updateProfile: async (
    uid: string,
    values: EditProfileValues
  ): Promise<ResponseUpdateProfileDto> => {
    // Mover avatar de temp para pasta permanente se necessário
    if (values.avatarId?.startsWith(`${TEMP_FOLDER}/`)) {
      const currentUser = await findUserByUid(uid);
      if (!currentUser) throw new NotFoundError("Usuário não encontrado.");
      const oldAvatarId = currentUser.avatarId ?? null;

      const moved = await objectStorageService.moveImageFromTemp(values.avatarId, "profile");
      values.avatarId = moved.newPublicId;
      values.avatar = moved.newUrl;

      if (oldAvatarId && oldAvatarId !== moved.newPublicId) {
        try {
          await objectStorageService.deleteImage(oldAvatarId);
        } catch (err) {
          console.warn("(updateProfile) Falha ao deletar avatar antigo do Cloudinary:", err);
        }
      }
    }

    try {
      const updatedUser = await updateUserByUidLean(uid, values);

      if (!updatedUser) {
        throw new BadRequestError("Houve um erro ao atualizar perfil");
      }

      const updatedFields: ResponseUpdateProfileDto = extractUpdatedFields(
        updatedUser,
        values
      );

      try {
        await recordUserActivity({
          userId: updatedUser.id,
          kind: "user-profile-updated",
          message: "Perfil atualizado",
          entity: { type: "user", label: updatedUser.name },
          actor: { id: updatedUser.id, name: updatedUser.name, username: updatedUser.username, avatarUrl: updatedUser.avatar },
        });
      } catch (err) {
        console.error("(updateProfile) Falha ao registrar activity:", err);
      }

      return updatedFields;
    } catch (err) {
      console.error("Houve um erro ao atualizar perfil: ", err);
      throw new InternalServerError("Erro ao atualizar perfil");
    }
  },

  deleteProfilePicture: async (
    uid: string
  ): Promise<ResponseDeleteProfilePictureDto> => {
    try {
      const user = await findUserByUid(uid);

      if (!user) {
        throw new NotFoundError("Usuário não encontrado");
      }

      const hasAvatar = Boolean(user.avatar);
      const hasAvatarId = Boolean(user.avatarId);

      // Se não houver imagem, retorna erro
      if (!hasAvatar) {
        throw new BadRequestError("Imagem de perfil não encontrada.");
      }

      // Se for uma imagem hospedada no Cloudinary, tenta deletar
      if (hasAvatarId) {
        try {
          await objectStorageService.deleteImageByPublicId(user.avatarId!);
        } catch (err) {
          console.warn(
            "(deleteProfilePicture) Falha ao deletar imagem no Cloudinary:",
            err
          );
        }
      }

      // Atualiza avatar e avatarId no banco
      await updateUserByUidLean(uid, {
        avatar: "",
        avatarId: null,
      });

      return { avatar: "", avatarId: null };
    } catch (err) {
      const error = err as Error;
      console.error(error);
      throw new InternalServerError(error.message);
    }
  },

  getPublicProfile: async (username?: string): Promise<ResponsePublicProfileDto> => {
    if (!username) {
      throw new BadRequestError("Username não informado.");
    }

    const user = await findUserByUsernameLean(username);

    if (!user || user.isDeleted) {
      throw new NotFoundError("Perfil não encontrado.");
    }

    return {
      name: user.name,
      username: user.username,
      avatar: user.avatar || null,
      createdAt: user.createdAt,
      role: user.role,
    };
  },
};
