// =============================
// Serviços de Sessão do Usuário
// =============================

import { firebaseAuthService } from "@resources/firebase";
import {
  findUserByIdLean,
  findUserByUidLean,
  initializeStaticPopupsByUid,
  completeWelcomePopupByUid,
} from "../repositories/user.repository";
import { InternalServerError, NotFoundError, UnauthorizedError } from "@utils/errors";
import { UserResponseDto } from "../dtos/response/user.dto";
import { AppUser } from "@app-types/user/user.types";

const session = {
  getUserFromSession: async (sessionCookie: string): Promise<UserResponseDto> => {
    if (!sessionCookie) {
      throw new UnauthorizedError("Sessão inválida ou expirada.");
    }

    try {
      const decodedClaims =
        await firebaseAuthService.sessionCookies.verifySessionCookie(
          sessionCookie
        );
      const user = await findUserByUidLean(decodedClaims.uid);

      if (!user) {
        throw new NotFoundError("Usuário não encontrado");
      }

      // Migração: inicializa staticPopups para usuários que ainda não possuem o campo
      if (!user.staticPopups) {
        await initializeStaticPopupsByUid(decodedClaims.uid);
        user.staticPopups = { welcome: { completedAt: null } };
      }

      return user;
    } catch (error) {
      throw new InternalServerError("Erro inesperado ao buscar usuário");
    }
  },
};

const getAppUser = async (userId: string): Promise<AppUser> => {
  const user = await findUserByIdLean(userId);
  if (!user) throw new NotFoundError("Usuário não encontrado");
  return {
    id: user.id,
    avatar: user.avatar || "",
    email: user.email,
    name: user.name,
    username: user.username,
    role: user.role
  };
};

const staticPopups = {
  completeWelcome: async (uid: string): Promise<void> => {
    await completeWelcomePopupByUid(uid);
  },
};

export const userService = {
  session,
  getAppUser,
  staticPopups,
};
