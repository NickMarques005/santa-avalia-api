import {
  createVerificationAccountToken,
  deleteVerificationToken,
  findVerificationAccountToken,
  findVerificationAccountTokenByUserId,
} from "../repositories/verificationToken.repository";
import * as userRepository from "../../users/repositories/user.repository";

import { firebaseAuthService } from "@resources/firebase";

import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  UnprocessableEntityError,
} from "@utils/errors";
import { handleFirebaseError } from "@utils/handlers/response/errors/firebaseErrorHandler";

import { UserCredentials } from "@app-types/user/credentials.types";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import { canSignUpWithEmail } from "@utils/user/verifyRole";
import { UserRecord } from "firebase-admin/auth";
import { resolveUserStatusAfterVerification } from "@utils/user/resolveUserStatus";
import { createRequest } from "@domains/requests/repositories/request.repository";
import { Types } from "mongoose";

export const signUpService = {
  /**
   * Cadastra novo usuário com email/senha (Firebase + Banco de dados) e envia e-mail de verificação.
   * Status é definido na criação: institutional → active, demais → awaiting_approval.
   * Email verificado é controlado por isEmailVerified, independente do status.
   */
  async execute(credentials: UserCredentials): Promise<void> {
    const { name, username, email, password, role } = credentials;

    const requireInstitutionalSignup =
      process.env.REQUIRE_INSTITUTIONAL_SIGNUP === "true";

    if (requireInstitutionalSignup && !canSignUpWithEmail(email, role)) {
      throw new UnauthorizedError(
        `Para o cargo ${role}, utilize um e-mail institucional @${process.env.INSTITUTIONAL_DOMAIN || "unisanta.br"}.`,
      );
    }

    const existingUser = await userRepository.findUserByEmail(email);
    if (existingUser)
      throw new UnprocessableEntityError("Esse E-mail já está em uso!");

    const existingUsername = await userRepository.findUserByUsername(username);
    if (existingUsername)
      throw new UnprocessableEntityError("Esse nome de usuário já está em uso!");

    try {
      await firebaseAuthService.userManagement.getUserByEmail(email);
      throw new BadRequestError("Esse E-mail já está registrado no Firebase!");
    } catch (error) {
      if ((error as any).code !== "auth/user-not-found")
        handleFirebaseError(error);
    }

    let firebaseUser: UserRecord;
    try {
      firebaseUser = await firebaseAuthService.userManagement.createUser(email, password);
    } catch (error) {
      handleFirebaseError(error);
      return;
    }

    const status = resolveUserStatusAfterVerification(email);

    const newUser = await userRepository.createUser({
      uid: firebaseUser.uid,
      name,
      username,
      email,
      role,
      status,
      isEmailVerified: false,
    });

    const verifyAccountToken = await createVerificationAccountToken(newUser._id.toString());

    try {
      await addTransactionalEmailJob({
        type: "account-verification",
        payload: {
          name,
          email,
          role,
          verifyLink: `${process.env.FRONTEND_AUTH_URL}/verificar-conta?token=${verifyAccountToken}`,
        },
      });
    } catch (err) {
      console.error("Erro ao enfileirar email de verificação:", err);
    }
  },

  /**
   * Verifica a conta do usuário a partir do token enviado por e-mail.
   * Marca isEmailVerified = true. O status já foi definido no signup.
   * Se o status for awaiting_approval, cria automaticamente uma solicitação de validação.
   *
   * Usuários criados pelo admin nascem com requiresPasswordSetup: true (a conta
   * Firebase existe com uma senha aleatória que ninguém conhece) — para esses,
   * newPassword é obrigatório aqui e substitui a senha aleatória pela senha real
   * escolhida pelo usuário. Para o fluxo padrão de self-signup (requiresPasswordSetup
   * false/ausente), newPassword é ignorado e o comportamento é inalterado.
   */
  async verifyAccount(token: string, newPassword?: string): Promise<void> {
    if (!token) throw new BadRequestError("Token de verificação ausente.");

    const tokenRecord = await findVerificationAccountToken(token);
    if (!tokenRecord) throw new NotFoundError("Token inválido ou já expirado.");
    if (tokenRecord.expiresAt < new Date()) {
      await deleteVerificationToken(token);
      throw new BadRequestError("Token expirado. Solicite um novo e-mail de verificação.");
    }

    const user = await userRepository.findUserById(tokenRecord.userId.toString());
    if (!user) throw new NotFoundError("Usuário não encontrado.");
    if (user.isEmailVerified) {
      await deleteVerificationToken(token);
      throw new ConflictError("Sua conta já foi verificada.");
    }

    const mustSetupPassword = user.requiresPasswordSetup === true;
    if (mustSetupPassword && !newPassword) {
      throw new BadRequestError("Esta conta precisa definir uma senha para continuar.");
    }

    user.isEmailVerified = true;
    if (mustSetupPassword) {
      user.requiresPasswordSetup = false;
    }
    await user.save();

    await firebaseAuthService.userManagement.updateUserFields(user.uid, {
      emailVerified: true,
      ...(mustSetupPassword ? { password: newPassword } : {}),
    });

    await deleteVerificationToken(token);

    if (user.status === "awaiting_approval") {
      try {
        await createRequest({
          type: "account_validation",
          priority: "high",
          requesterId: new Types.ObjectId(user._id.toString()),
          requesterName: user.name,
          title: `Validação de conta — ${user.name}`,
          message: `${user.name} (${user.email}) concluiu o cadastro e aguarda aprovação para acessar o sistema.`,
          expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        });
      } catch (err) {
        console.error("Erro ao criar solicitação de validação:", err);
      }
    }

    await addTransactionalEmailJob({
      type: "welcome-user",
      payload: { name: user.name, email: user.email },
    });
  },

  async resendAccountVerification(
    email: string,
  ): Promise<{ canResend: boolean; secondsLeft?: number }> {
    if (!email) throw new BadRequestError("E-mail não informado.");

    const user = await userRepository.findUserByEmail(email);
    if (!user) throw new NotFoundError("Usuário não encontrado.");

    if (user.isEmailVerified) {
      throw new ConflictError("Essa conta já foi verificada. Faça login normalmente.");
    }

    const existingToken = await findVerificationAccountTokenByUserId(user._id.toString());

    if (existingToken) {
      const now = new Date();
      const diffInSeconds = Math.floor(
        (now.getTime() - existingToken.createdAt.getTime()) / 1000,
      );

      if (diffInSeconds < 60) {
        return { canResend: false, secondsLeft: 60 - diffInSeconds };
      }

      await deleteVerificationToken(existingToken.token);
    }

    const newToken = await createVerificationAccountToken(user._id.toString());

    try {
      await addTransactionalEmailJob({
        type: "account-verification",
        payload: {
          name: user.name,
          email: user.email,
          role: user.role,
          verifyLink: `${process.env.FRONTEND_BASE_URL}/auth/verificar-conta?token=${newToken}`,
        },
      });
    } catch (err) {
      console.error("Erro ao enfileirar email de verificação:", err);
      throw new BadRequestError(
        "Erro ao tentar enviar o e-mail de verificação. Tente novamente mais tarde.",
      );
    }

    return { canResend: true, secondsLeft: 60 };
  },
};
