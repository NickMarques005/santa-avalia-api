// =============================
// Serviços de Sessão do Usuário
// =============================

import { UserData } from "@app-types/user/user";
import { firebaseAuthService } from "@resources/firebase";
import { findUserByUid } from "../repositories/user.repository";
import { InternalServerError, NotFoundError } from "@utils/errors";

const session = {
    getUserFromSession: async (sessionCookie: string): Promise<UserData> => {
        if (!sessionCookie) {
            throw { statusCode: 401, message: "Sessão inválida ou expirada." };
        }
    
        try {
            const decodedClaims = await firebaseAuthService.sessionCookies.verifySessionCookie(sessionCookie);
            const user = await findUserByUid(decodedClaims.uid);
    
            if (!user) {
                throw new NotFoundError("Usuário não encontrado");
            }
    
            const userData: UserData = {
                name: user.name,
                email: user.email,
                role: user.role,
                avatar: user.avatar,
                uid: user.uid,
                createdAt: user.createdAt,
                updatedAt: user.updatedAt
            }

            return userData;
        } catch (error) {
            throw new InternalServerError("Erro inesperado ao buscar usuário");
        }
    }
}

export const userService = {
    session
}