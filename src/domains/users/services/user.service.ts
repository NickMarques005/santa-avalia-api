// =============================
// Serviços de Sessão do Usuário
// =============================

import { firebaseAuthService } from "@resources/firebase";
import { findUserByIdLean, findUserByUidLean } from "../repositories/user.repository";
import { InternalServerError, NotFoundError } from "@utils/errors";
import { UserResponseDto } from "../types/dtos/response/user.dto";
import { AppUser } from "@app-types/user/user.types";

const session = {
  getUserFromSession: async (sessionCookie: string): Promise<UserResponseDto> => {
    if (!sessionCookie) {
      throw { statusCode: 401, message: "Sessão inválida ou expirada." };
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

export const userService = {
  session,
  getAppUser
};
