import {
  BadRequestError,
  InternalServerError,
  NotFoundError,
} from "@utils/errors";
import {
  findUserByUid,
  findUserByUidIncludingDeleted,
  findUserByUsername,
  reactivateUserByUid,
  softDeleteUserByUid,
  updateUserByUidLean,
} from "@domains/users/repositories/user.repository";
import { userManagement } from "@resources/firebase/services/firebaseAuth.service";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";

const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,20}$/;

export const accountService = {
  async updateUsername(uid: string, newUsername: string) {
    const isValid = USERNAME_REGEX.test(newUsername);
    if (!isValid) {
      throw new BadRequestError(
        "Nome de usuário inválido. Use entre 3 e 20 caracteres e apenas letras, números, ., _ ou -"
      );
    }

    const existingUser = await findUserByUsername(newUsername);
    if (existingUser && existingUser.uid !== uid) {
      if (existingUser.uid === uid) {
        throw new BadRequestError("Você já está usando esse nome de usuário.");
      } else {
        throw new BadRequestError("Esse nome de usuário já está em uso.");
      }
    }

    const updatedUser = await updateUserByUidLean(uid, {
      username: newUsername,
    });

    if (!updatedUser) throw new NotFoundError("Usuário não encontrado");

    return updatedUser.username;
  },
  async delete(uid: string) {
    const user = await findUserByUid(uid);
    if (!user) throw new NotFoundError("Usuário não encontrado");

    // Deletar imagem do Cloudinary, se houver
    if (user.avatarId) {
      try {
        await objectStorageService.deleteImageByPublicId(user.avatarId);
      } catch (err) {
        console.warn(
          "(deleteAccount) Falha ao deletar imagem do Cloudinary:",
          err
        );
      }
    }

    // Desativar usuário no Firebase (soft delete)
    try {
      await userManagement.softDeleteUser(user.uid);
    } catch (err) {
      console.error(
        "(deleteAccount) Falha ao desativar usuário no Firebase:",
        err
      );
      throw new InternalServerError("Erro ao desativar conta no Firebase.");
    }

    // Soft delete no MongoDB
    try {
      await softDeleteUserByUid(user.uid);
    } catch (err) {
      console.error("(deleteAccount) Falha ao aplicar soft delete:", err);
      throw new InternalServerError("Erro ao aplicar soft delete no banco.");
    }

    console.log(
      `[deleteAccountService] Conta ${user.email} excluída com sucesso.`
    );
    return;
  },

  async reactivate(uid: string) {
    const user = await findUserByUidIncludingDeleted(uid);
    if (!user) throw new NotFoundError("Usuário não encontrado.");

    if (!user.deletedAt) {
      throw new BadRequestError("Essa conta já está ativa.");
    }

    // Reativar usuário no Firebase
    try {
      await userManagement.reactivateUser(user.uid); // você criará esse método abaixo
    } catch (err) {
      console.error("(reactivateAccount) Falha ao reativar no Firebase:", err);
      throw new InternalServerError("Erro ao reativar conta no Firebase.");
    }

    // Reativar no MongoDB (remoção de soft delete)
    try {
      await reactivateUserByUid(user.uid);
    } catch (err) {
      console.error("(reactivateAccount) Falha ao reativar no banco:", err);
      throw new InternalServerError("Erro ao reativar conta no banco.");
    }

    console.log(`[reactivateAccount] Conta ${user.email} reativada com sucesso.`);
    return;
  },
};
