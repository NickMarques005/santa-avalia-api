import { findUserByUid } from "../../repositories/user/user.repository";
import { firebaseAuthService } from "../../resources/firebase";
import { UserData } from "../../types/user/user";
import { InternalServerError, NotFoundError } from "../../utils/errors";

// =============================
// Serviços de Sessão do Usuário
// =============================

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