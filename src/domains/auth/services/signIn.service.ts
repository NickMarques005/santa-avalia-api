import { CookieOptions } from "express";
import { createVerificationAccountToken } from "../repositories/verificationToken.repository";
import * as userRepository from "../../users/repositories/user.repository";

import { firebaseAuthService } from "@resources/firebase";

import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "@utils/errors";
import { handleFirebaseError } from "@utils/handlers/response/errors/firebaseErrorHandler";
import { sessionCookieDuration } from "@utils/cookies/cookieDuration";
import {
  checkUserRole,
  validateInstitutionalUser,
} from "@utils/user/verifyRole";

import { UserRoleType } from "@app-types/user/role.types";
import { addAccountVerificationEmailJob } from "@resources/queues/workers/mail/accountVerification/accountVerification.mail.job";
import { addSessionInternal } from "@domains/sessions/internal/addSession.internal.service";
import { BASE_COOKIE_OPTIONS } from "../constants/session.constant";

// =============================
// Serviços de Login / Sessão
// =============================
export const signInService = {
  /**
   * Checa se o usuário pode fazer login (email existe e está verificado)
   */
  async checkBeforeSignIn(
    email: string,
    chosenRole?: UserRoleType,
  ): Promise<void> {
    if (!chosenRole) {
      throw new BadRequestError("O papél do usuário não foi selecionado.");
    }

    const user = await userRepository.findUserByEmail(email);
    if (!user) throw new NotFoundError("E-mail não encontrado.");

    const requireInstitutionalLogin =
      process.env.REQUIRE_INSTITUTIONAL_LOGIN === "true";

    // Verificação de permissão de cargo com o e-mail institucional
    if (
      requireInstitutionalLogin &&
      !validateInstitutionalUser(user.email, user.role)
    ) {
      throw new UnauthorizedError(
        "Esta conta não possui permissão para acessar o sistema com esse cargo.",
      );
    }

    if (!checkUserRole(user, chosenRole))
      throw new UnauthorizedError(
        `Esse e-mail de usuário não pertence ao cargo de ${chosenRole}`,
      );

    if (!user.isEmailVerified) {
      const token = await createVerificationAccountToken(user._id.toString());

      try {
        await addAccountVerificationEmailJob({
          name: user.name,
          email: user.email,
          role: user.role,
          verifyLink: `${process.env.FRONTEND_BASE_URL}/auth/verificar-conta?token=${token}`,
        });
      } catch (err) {
        console.error(err);
      }

      throw new BadRequestError("Sua conta ainda não foi verificada.");
    }
  },

  /**
   * Cria um cookie de sessão do Firebase baseado no ID Token (enviado pelo client)
   */
  async createSession(
    userIdToken: string,
    ipAddress: string,
    userAgent: string,
    sessionOnly?: boolean,
  ): Promise<{
    sessionCookie: string;
    sessionId: string;
    options: CookieOptions;
  }> {
    const expiresIn = sessionOnly
      ? sessionCookieDuration.SHORT
      : sessionCookieDuration.LONG;

    try {
      const sessionCookie =
        await firebaseAuthService.sessionCookies.createSessionCookie(
          userIdToken,
          expiresIn,
        );

      const decodedIdToken =
        await firebaseAuthService.customToken.verify(userIdToken);

      // Cria uma sessão do usuário no banco
      const sessionId = await addSessionInternal({
        uid: decodedIdToken.uid,
        ipAddress,
        userAgent,
      });

      const options: CookieOptions = {
        ...BASE_COOKIE_OPTIONS,
        maxAge: sessionOnly ? undefined : expiresIn,
      };

      return { sessionCookie, sessionId, options };
    } catch (err: any) {
      handleFirebaseError(err);
      throw new BadRequestError(
        "Erro ao criar sessão. Tente novamente mais tarde.",
      );
    }
  },
};
