import * as userRepository from "../../users/repositories/user.repository";

import { firebaseAuthService } from "@resources/firebase";

import { BadRequestError, NotFoundError } from "@utils/errors";

import { createResetPasswordToken, deleteResetPasswordToken, findResetPasswordToken } from "../repositories/resetPasswordToken.repository";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import { handleFirebaseError } from "@utils/handlers/response/errors/firebaseErrorHandler";


export const resetPasswordService = {
    async requestReset(email: string) {
        const user = await userRepository.findUserByEmail(email);
        if (!user) throw new NotFoundError("Usuário não encontrado.");

        const token = await createResetPasswordToken(user._id.toString());

        await addTransactionalEmailJob({
            type: "reset-password",
            payload: {
                name: user.name,
                email: user.email,
                resetLink: `${process.env.FRONTEND_BASE_URL}/auth/resetar-senha?token=${token}`,
            },
        });
    },

    async validateToken(token: string) {
        const tokenDoc = await findResetPasswordToken(token);
        if (!tokenDoc || tokenDoc.expiresAt < new Date()) {
            throw new BadRequestError("Token inválido ou expirado.");
        }
    },

    async changePassword(token: string, newPassword: string) {
        const tokenDoc = await findResetPasswordToken(token);
        if (!tokenDoc || tokenDoc.expiresAt < new Date()) {
            throw new BadRequestError("Token inválido ou expirado.");
        }

        const user = await userRepository.findUserById(tokenDoc.userId.toString());
        if (!user) throw new NotFoundError("Usuário não encontrado.");

        // Alteração da senha nova
        try {
            await firebaseAuthService.userManagement.updateUser(user.uid, undefined, newPassword);
        }
        catch (error) {
            handleFirebaseError(error);
            return;
        }

        // Remove o token de reset de senha
        await deleteResetPasswordToken(token);
    }
};
