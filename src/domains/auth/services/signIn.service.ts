import { CookieOptions } from "express";
import { createVerificationAccountToken } from "../repositories/verificationToken.repository";
import * as userRepository from "../../users/repositories/user.repository";

import { firebaseAuthService } from "@resources/firebase";

import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "@utils/errors";
import { handleFirebaseError } from "@utils/handlers/response/errors/firebaseErrorHandler";
import { sessionCookieDuration } from "@utils/cookies/cookieDuration";
import {
  canSignInWithEmail,
  checkUserRole,
} from "@utils/user/verifyRole";

import { UserRoleType } from "@app-types/user/role.types";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import { addSessionInternal } from "@domains/sessions/internal/addSession.internal.service";
import { BASE_COOKIE_OPTIONS } from "../constants/session.constant";

export const signInService = {
  async checkBeforeSignIn(email: string, chosenRole?: UserRoleType): Promise<void> {
    if (!chosenRole) {
      throw new BadRequestError("O papél do usuário não foi selecionado.");
    }

    const user = await userRepository.findUserByEmail(email);
    if (!user) throw new NotFoundError("E-mail não encontrado.");

    const requireInstitutionalLogin =
      process.env.REQUIRE_INSTITUTIONAL_LOGIN === "true";

    if (requireInstitutionalLogin && !canSignInWithEmail(user.email, user.role)) {
      throw new UnauthorizedError(
        "Esta conta não possui permissão para acessar o sistema. Apenas e-mails institucionais podem entrar com esse cargo.",
      );
    }

    if (!(await checkUserRole(user, chosenRole)))
      throw new UnauthorizedError(
        `Esse e-mail de usuário não pertence ao cargo de ${chosenRole}`,
      );

    if (!user.isEmailVerified) {
      const token = await createVerificationAccountToken(user._id.toString());

      try {
        await addTransactionalEmailJob({
          type: "account-verification",
          payload: {
            name: user.name,
            email: user.email,
            role: user.role,
            verifyLink: `${process.env.FRONTEND_BASE_URL}/auth/verificar-conta?token=${token}`,
          },
        });
      } catch (err) {
        console.error(err);
      }

      throw new BadRequestError("Sua conta ainda não foi verificada.");
    }

    if (user.status === "inactive") {
      throw new ForbiddenError(
        "Sua conta foi desativada. Solicite a reativação pelo link enviado ao seu e-mail.",
        "ACCOUNT_INACTIVE",
      );
    }
  },

  async createSession(
    userIdToken: string,
    ipAddress: string,
    userAgent: string,
    sessionOnly?: boolean,
    previousSessionId?: unknown,
  ): Promise<{ sessionCookie: string; sessionId: string; options: CookieOptions; userStatus: string }> {
    const expiresIn = sessionOnly
      ? sessionCookieDuration.SHORT
      : sessionCookieDuration.LONG;

    try {
      const decodedIdToken = await firebaseAuthService.customToken.verify(userIdToken);

      // Proteção contra bypass: verifica status antes de criar o cookie
      const user = await userRepository.findUserByUid(decodedIdToken.uid);
      if (!user) throw new NotFoundError("Usuário não encontrado.");
      if (user.status === "inactive") {
        throw new ForbiddenError(
          "Sua conta foi desativada. Solicite a reativação pelo link enviado ao seu e-mail.",
          "ACCOUNT_INACTIVE",
        );
      }

      const sessionCookie =
        await firebaseAuthService.sessionCookies.createSessionCookie(userIdToken, expiresIn);

      const sessionId = await addSessionInternal({
        uid: decodedIdToken.uid,
        ipAddress,
        userAgent,
        expiresIn,
        previousSessionId,
      });

      const options: CookieOptions = {
        ...BASE_COOKIE_OPTIONS,
        maxAge: sessionOnly ? undefined : expiresIn,
      };

      return { sessionCookie, sessionId, options, userStatus: user.status };
    } catch (err: any) {
      if (err instanceof ForbiddenError || err instanceof NotFoundError) throw err;
      handleFirebaseError(err);
      throw new BadRequestError("Erro ao criar sessão. Tente novamente mais tarde.");
    }
  },
};
