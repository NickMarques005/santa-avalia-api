import { firebaseAuthService } from "@resources/firebase";
import { findUserByUid } from "@domains/users/repositories/user.repository";
import { NotFoundError, UnauthorizedError } from "@utils/errors";
import { handleFirebaseError } from "@utils/handlers/response/errors/firebaseErrorHandler";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordUserActivity } from "@domains/activities/services/userActivity.service";
import { deleteAllSessionsByUid } from "@domains/sessions/repositories/session.repository";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";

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

    // Senha nova = todos os dispositivos saem (inclusive este): revoga os tokens do Firebase e apaga as sessões do banco.
    try {
      await firebaseAuthService.sessionCookies.revokeRefreshTokens(user.uid);
      await deleteAllSessionsByUid(user.uid);
    } catch (err) {
      console.error("(updatePassword) Falha ao encerrar sessões:", err);
    }

    addTransactionalEmailJob({
      type: "password-updated",
      payload: { name: user.name, email: user.email },
    }).catch(() => {});

    try {
      await recordUserActivity({
        userId: String(user._id),
        kind: "user-password-changed",
        message: "Senha alterada",
        entity: { type: "user", label: user.name },
        actor: buildActivityActor(user),
      });
    } catch (err) {
      console.error("(updatePassword) Falha ao registrar activity:", err);
    }
  }
};
