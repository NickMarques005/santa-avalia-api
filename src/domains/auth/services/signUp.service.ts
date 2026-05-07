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
import { addAccountVerificationEmailJob } from "@resources/queues/workers/mail/accountVerification/accountVerification.mail.job";
import { addWelcomeUserEmailJob } from "@resources/queues/workers/mail/welcomeUser/welcomeUser.mail.job";
import { validateInstitutionalUser } from "@utils/user/verifyRole";
import { UserRecord } from "firebase-admin/auth";

// =============================
// Serviços de Cadastro de Usuário
// =============================
export const signUpService = {
  /**
   * Cadastra novo usuário com email/senha (Firebase + Banco de dados) e envia e-mail de verificação
   */
  async execute(credentials: UserCredentials): Promise<void> {
    const { name, username, email, password, role } = credentials;

    // Verificação de permissão de cargo com o e-mail institucional
    const requireInstitutionalSignup =
      process.env.REQUIRE_INSTITUTIONAL_SIGNUP === "true";

    if (requireInstitutionalSignup && !validateInstitutionalUser(email, role)) {
      throw new UnauthorizedError(
        `Para o cargo ${role}, utilize um e-mail institucional @${process.env.INSTITUTIONAL_DOMAIN || "unisanta.br"}.`,
      );
    }

    // Verificar existência no banco
    const existingUser = await userRepository.findUserByEmail(email);
    if (existingUser)
      throw new UnprocessableEntityError("Esse E-mail já está em uso!");

    // Verificar se já existe um usuário com o mesmo username
    const existingUsername = await userRepository.findUserByUsername(username);
    if (existingUsername)
      throw new UnprocessableEntityError(
        "Esse nome de usuário já está em uso!",
      );

    // Verificar se já existe no Firebase
    try {
      await firebaseAuthService.userManagement.getUserByEmail(email);
      throw new BadRequestError("Esse E-mail já está registrado no Firebase!");
    } catch (error) {
      if ((error as any).code !== "auth/user-not-found")
        handleFirebaseError(error);
    }

    // Verificar se o usuário tem permissão para se cadastrar de acordo com seu cargo e e-mail:
    /*if (!validateInstitutionalUser(credentials.email, credentials.role)) {
      throw new UnauthorizedError(
        `Este e-mail não tem permissão para se cadastrar com esse cargo. Apenas contas com @unisanta.br possuem permissão para se cadastrar com o cargo ${credentials.role}.`
      );
    }*/

    // Criar no Firebase
    let firebaseUser: UserRecord;
    try {
      firebaseUser = await firebaseAuthService.userManagement.createUser(
        email,
        password,
      );
    } catch (error) {
      handleFirebaseError(error);
      return;
    }

    // Criar no banco
    const newUser = await userRepository.createUser({
      uid: firebaseUser.uid,
      name,
      username,
      email,
      role,
      isEmailVerified: false,
    });

    // Gerar token de verificação
    const verifyAccountToken = await createVerificationAccountToken(
      newUser._id.toString(),
    );

    // Enviar e-mail de verificação
    try {
      await addAccountVerificationEmailJob({
        name,
        email,
        role,
        verifyLink: `${process.env.FRONTEND_AUTH_URL}/verificar-conta?token=${verifyAccountToken}`,
      });
    } catch (err) {
      console.error("Erro ao enfileirar email de verificação:", err);
    }

    return;
  },

  /**
   * Verifica a conta do usuário a partir do token enviado por e-mail
   */
  async verifyAccount(token: string): Promise<void> {
    if (!token) throw new BadRequestError("Token de verificação ausente.");

    const tokenRecord = await findVerificationAccountToken(token);
    if (!tokenRecord) throw new NotFoundError("Token inválido ou já expirado.");
    if (tokenRecord.expiresAt < new Date()) {
      await deleteVerificationToken(token);
      throw new BadRequestError(
        "Token expirado. Solicite um novo e-mail de verificação.",
      );
    }

    const user = await userRepository.findUserById(
      tokenRecord.userId.toString(),
    );
    if (!user) throw new NotFoundError("Usuário não encontrado.");
    if (user.isEmailVerified) {
      await deleteVerificationToken(token);
      throw new ConflictError("Sua conta já foi verificada.");
    }

    // Atualiza a verificação de email no mongo
    user.isEmailVerified = true;
    await user.save();

    // Atualiza a verificação de email no Firebase
    await firebaseAuthService.userManagement.updateUserFields(user.uid, {
      emailVerified: true,
    });

    // Exclui o token de verificação
    await deleteVerificationToken(token);

    // Envio de email de Boas-vindas
    await addWelcomeUserEmailJob({
      name: user.name,
      email: user.email,
    });
  },
  /**
   * Reenvia a verificação de conta por e-mail
   */
  async resendAccountVerification(
    email: string,
  ): Promise<{ canResend: boolean; secondsLeft?: number }> {
    if (!email) throw new BadRequestError("E-mail não informado.");

    const user = await userRepository.findUserByEmail(email);
    if (!user) throw new NotFoundError("Usuário não encontrado.");

    if (user.isEmailVerified) {
      throw new ConflictError(
        "Essa conta já foi verificada. Faça login normalmente.",
      );
    }

    const existingToken = await findVerificationAccountTokenByUserId(
      user._id.toString(),
    );

    if (existingToken) {
      const now = new Date();
      const diffInSeconds = Math.floor(
        (now.getTime() - existingToken.createdAt.getTime()) / 1000,
      );

      if (diffInSeconds < 60) {
        // Retorna o tempo em segundos faltando
        return { canResend: false, secondsLeft: 60 - diffInSeconds };
      }

      // Se passar um minuto então pode atualizar token de verificação
      await deleteVerificationToken(existingToken.token);
    }

    // Criação do novo token
    const newToken = await createVerificationAccountToken(user._id.toString());

    // Enviar e-mail
    try {
      await addAccountVerificationEmailJob({
        name: user.name,
        email: user.email,
        role: user.role,
        verifyLink: `${process.env.FRONTEND_BASE_URL}/auth/verificar-conta?token=${newToken}`,
      });
    } catch (err) {
      console.error("Erro ao enfileirar email de verificação:", err);
      throw new BadRequestError(
        "Erro ao tentar enviar o e-mail de verificação. Tente novamente mais tarde.",
      );
    }

    const secondsLeftToResend = 60;

    return { canResend: true, secondsLeft: secondsLeftToResend };
  },
};
