import * as userRepository from "../../users/repositories/user.repository";

import { firebaseAuthService } from "@resources/firebase";

import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "@utils/errors";
import { verifyRole } from "@utils/user/verifyRole";
import { accessPolicyService } from "@domains/accessPolicy/services/accessPolicy.service";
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
    previousSessionId,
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

    let user = await userRepository.findUserByEmail(email);

    // Conta já existente: o "cadastro" via SSO vira login, então vale a regra de entrar.
    if (user) await accessPolicyService.assertCanSignIn(user.email, user.role);

    if (!user) {
      await accessPolicyService.assertCanSignUp(email, userRole);

      const baseUsername = name?.split(" ")[0]?.toLowerCase() || email.split("@")[0];
      const username = await userRepository.generateUniqueUsername(baseUsername);

      const status = await accessPolicyService.resolveInitialStatus(email, userRole);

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
            requesterName: user.name,
            title: `Validação de conta — ${user.name}`,
            message: `${user.name} (${user.email}) realizou cadastro via SSO e aguarda aprovação para acessar o sistema.`,
            expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          });
        } catch (err) {
          console.error("Erro ao criar solicitação de validação:", err);
        }
      }
    }

    const session = await signInService.createSession(idToken, ipAddress, userAgent, false, previousSessionId);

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
    previousSessionId,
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

    const user = await userRepository.findUserByEmail(email);
    if (!user) throw new NotFoundError("Usuário não encontrado");

    await accessPolicyService.assertCanSignIn(user.email, user.role);

    if (user.status === "inactive") {
      throw new UnauthorizedError(
        "Sua conta foi desativada. Entre em contato com o administrador.",
      );
    }

    const session = await signInService.createSession(idToken, ipAddress, userAgent, false, previousSessionId);

    if (!session) {
      throw new BadRequestError("Erro ao criar sessão.");
    }

    const { sessionCookie, sessionId, options } = session;
    return { sessionCookie, sessionId, options };
  },
};
