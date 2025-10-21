import { firebaseAuthService } from "@resources/firebase";
import { findUserByUid } from "@domains/users/repositories/user.repository";
import { NotFoundError, UnauthorizedError } from "@utils/errors";
import { handleFirebaseError } from "@utils/handlers/response/errors/firebaseErrorHandler";

export const passwordService = {
  async updatePassword(uid: string, newPassword: string) {
    const user = await findUserByUid(uid);
    if (!user) throw new NotFoundError("Usuário não encontrado.");

    // Atualização da senha no Firebase Auth
    try {
      await firebaseAuthService.userManagement.updateUser(user.uid, undefined, newPassword);
    } catch (err) {
      handleFirebaseError(err);
    }
  }
};
