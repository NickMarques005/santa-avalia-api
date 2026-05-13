import * as userRepository from "../../users/repositories/user.repository";

import { firebaseAuthService } from "@resources/firebase";

import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "@utils/errors";
import { canSignInWithEmail, canSignUpWithEmail, verifyRole } from "@utils/user/verifyRole";
import { resolveUserStatusAfterVerification } from "@utils/user/resolveUserStatus";
import { createRequest } from "@domains/requests/repositories/request.repository";

import { Request_Body_SSO } from "@app-types/provider/provider.types";
import { signInService } from "./signIn.service";
import { Types } from "mongoose";

export const singleSignOnService = {
  async executeSignUp({
    credentials,
    idToken,
    userRole,
    ipAddress,
    userAgent,
  }: Request_Body_SSO): Promise<{ sessionCookie: string; sessionId: string; options: any }> {
    const { email, name, uid, avatar } = credentials;

    if (!email || !name || !uid || !userRole) {
      throw new BadRequestError("Dados incompletos para autenticação.");
    }

    if (!verifyRole(userRole)) {
      throw new BadRequestError("O tipo de papel do usuário é inválido. Tente novamente.");
    }

    if (!idToken) {
      throw new BadRequestError("Token não especificado");
    }

    await firebaseAuthService.customToken.verify(idToken);

    if (!canSignUpWithEmail(email, userRole)) {
      if (process.env.NODE_ENV === "production") {
        throw new UnauthorizedError(
          "E-mails de administradores e gerentes devem ser institucionais (@unisanta.br).",
        );
      } else {
        console.log(
          "(TESTE) Este e-mail não é institucional! Para cadastrar como gerente ou administrador é necessário um e-mail @unisanta.br autorizado.",
        );
      }
    }

    let user = await userRepository.findUserByEmail(email);

    if (!user) {
      const baseUsername = name?.split(" ")[0]?.toLowerCase() || email.split("@")[0];
      const username = await userRepository.generateUniqueUsername(baseUsername);

      const status = resolveUserStatusAfterVerification(email);

      user = await userRepository.createUser({
        email,
        name,
        username,
        uid,
        role: userRole,
        avatar: avatar || "",
        isEmailVerified: true,
        status,
      });

      if (status === "awaiting_approval") {
        try {
          await createRequest({
            type: "account_validation",
            priority: "high",
            requesterId: new Types.ObjectId(user._id.toString()),
            title: `Validação de conta — ${user.name}`,
            message: `${user.name} (${user.email}) realizou cadastro via SSO e aguarda aprovação para acessar o sistema.`,
            expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          });
        } catch (err) {
          console.error("Erro ao criar solicitação de validação:", err);
        }
      }
    }

    const session = await signInService.createSession(idToken, ipAddress, userAgent);

    if (!session) {
      throw new BadRequestError("Erro ao criar sessão.");
    }

    const { sessionCookie, sessionId, options } = session;
    return { sessionCookie, sessionId, options };
  },

  async executeSignIn({
    credentials,
    idToken,
    userRole,
    ipAddress,
    userAgent,
  }: Request_Body_SSO): Promise<{ sessionCookie: string; sessionId: string; options: any }> {
    const { email } = credentials;

    if (!email || !userRole) {
      throw new BadRequestError("Dados incompletos para autenticação.");
    }

    if (!verifyRole(userRole)) {
      throw new BadRequestError("O tipo de papel do usuário é inválido. Tente novamente.");
    }

    if (!idToken) {
      throw new BadRequestError("Token não especificado");
    }

    await firebaseAuthService.customToken.verify(idToken);

    if (!canSignInWithEmail(email, userRole)) {
      if (process.env.NODE_ENV === "production") {
        throw new UnauthorizedError(
          "E-mails de administradores e gerentes devem ser institucionais (@unisanta.br).",
        );
      } else {
        console.log(
          "(TESTE) Este e-mail não é institucional! Para logar como gerente ou administrador é necessário um e-mail @unisanta.br autorizado.",
        );
      }
    }

    const user = await userRepository.findUserByEmail(email);
    if (!user) throw new NotFoundError("Usuário não encontrado");

    if (user.status === "awaiting_approval") {
      throw new UnauthorizedError(
        "Sua conta aguarda aprovação de um administrador. Você será notificado quando o acesso for liberado.",
      );
    }

    if (user.status === "inactive") {
      throw new UnauthorizedError(
        "Sua conta foi desativada. Entre em contato com o administrador.",
      );
    }

    const session = await signInService.createSession(idToken, ipAddress, userAgent);

    if (!session) {
      throw new BadRequestError("Erro ao criar sessão.");
    }

    const { sessionCookie, sessionId, options } = session;
    return { sessionCookie, sessionId, options };
  },
};
