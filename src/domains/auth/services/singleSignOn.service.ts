import * as userRepository from "../../users/repositories/user.repository";

import { firebaseAuthService } from "@resources/firebase";

import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "@utils/errors";
import { validateInstitutionalUser, verifyRole } from "@utils/user/verifyRole";

import {
  ProviderType,
  Request_Body_SSO,
} from "@app-types/provider/provider.types";
import { signInService } from "./signIn.service";

// =============================
// Serviços de SSO (Google / Microsoft)
// =============================
export const singleSignOnService = {
  /**
   * Autentica (ou cria) o usuário no banco com base nos dados do Firebase (SSO)
   */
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
      throw new BadRequestError(
        "O tipo de papel do usuário é inválido. Tente novamente."
      );
    }

    if (!idToken) {
      throw new BadRequestError("Token não especificado");
    }

    // Verificação do token de verificação
    const decodedToken = await firebaseAuthService.customToken.verify(idToken);

    const isInstitutionalUser = validateInstitutionalUser(email, userRole);
    if (!isInstitutionalUser) {
      if (process.env.NODE_ENV == "production") {
        throw new UnauthorizedError(
          "E-mails de administradores e gerentes devem ser institucionais (@unisanta.br)."
        );
      } else {
        console.log(
          "(TESTE) Este e-mail não é institucional! Para ser logado como gerente e administrador é necessário que seja um e-mail institucional autorizado @unisanta.br"
        );
      }
    }

    let user = await userRepository.findUserByEmail(email);

    if (!user) {
      const baseUsername =
        name?.split(" ")[0]?.toLowerCase() || email.split("@")[0];
      const username = await userRepository.generateUniqueUsername(
        baseUsername
      );

      user = await userRepository.createUser({
        email,
        name,
        username,
        uid,
        role: userRole,
        avatar: avatar || "",
        isEmailVerified: true,
      });
    }

    // Cria a sessão do usuário autenticado por SSO:
    const session = await signInService.createSession(
      idToken,
      ipAddress,
      userAgent
    );

    if (!session) {
      throw new BadRequestError("Erro ao criar sessão.");
    }

    const { sessionCookie, sessionId,  options } = session;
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
      throw new BadRequestError(
        "O tipo de papel do usuário é inválido. Tente novamente."
      );
    }

    if (!idToken) {
      throw new BadRequestError("Token não especificado");
    }

    // Verificação do Token de autenticação
    const decodedToken = await firebaseAuthService.customToken.verify(idToken);

    const isInstitutionalUser = validateInstitutionalUser(email, userRole);
    if (!isInstitutionalUser) {
      if (process.env.NODE_ENV == "production") {
        throw new UnauthorizedError(
          "E-mails de administradores e gerentes devem ser institucionais (@unisanta.br)."
        );
      } else {
        console.log(
          "(TESTE) Este e-mail não é institucional! Para ser logado como gerente e administrador é necessário que seja um e-mail institucional autorizado @unisanta.br"
        );
      }
    }

    let user = await userRepository.findUserByEmail(email);

    if (!user) {
      throw new NotFoundError("Usuário não encontrado");
    }

    // Cria a sessão do usuário autenticado por SSO:
    const session = await signInService.createSession(idToken, ipAddress, userAgent);

    if (!session) {
      throw new BadRequestError("Erro ao criar sessão.");
    }

    const { sessionCookie, sessionId, options } = session;
    return { sessionCookie, sessionId, options };
  },
};
