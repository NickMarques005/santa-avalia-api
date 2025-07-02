import { CookieOptions } from "express";
import {
    createVerificationAccountToken
} from "../repositories/verificationToken.repository";
import * as userRepository from "../../users/repositories/user.repository";

import { firebaseAuthService } from "@resources/firebase";

import { BadRequestError, NotFoundError, UnauthorizedError } from "@utils/errors";
import { handleFirebaseError } from "@utils/handlers/response/errors/firebaseErrorHandler";
import { sessionCookieDuration } from "@utils/cookies/cookieDuration";
import { checkUserRole } from "@utils/user/verifyRole";

import { UserRoleType } from "@app-types/user/role";
import { addAccountVerificationEmailJob } from "@resources/queues/workers/mail/accountVerification/accountVerification.mail.job";

// =============================
// Serviços de Login / Sessão
// =============================
export const signInService = {
    /**
     * Checa se o usuário pode fazer login (email existe e está verificado)
     */
    async checkBeforeSignIn(email: string, chosenRole?: UserRoleType): Promise<void> {
        if (!chosenRole) {
            throw new BadRequestError("O papél do usuário não foi selecionado.");
        }

        console.log("Dados do email e chosenRole: ", email, " ", chosenRole);

        const user = await userRepository.findUserByEmail(email);
        if (!user) throw new NotFoundError("E-mail não encontrado.");

        console.log("user achado: ", user);

        if (!checkUserRole(user, chosenRole)) throw new UnauthorizedError(`Esse usuário não pertence ao papél de ${chosenRole}`);

        console.log("Usuario encontrado");

        if (!user.isEmailVerified) {
            const token = await createVerificationAccountToken(user._id.toString());

            try {
                await addAccountVerificationEmailJob({
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    verifyLink: `${process.env.FRONTEND_BASE_URL}/auth/verificar-conta?token=${token}`,
                });
            } catch (err) {
                console.error(err);
            }

            throw new BadRequestError("Sua conta ainda não foi verificada.");
        }

        console.log("Tudo certo com o usuário!");
    },

    /**
     * Cria um cookie de sessão do Firebase baseado no ID Token (enviado pelo client)
     */
    async createSession(userIdToken: string, sessionOnly?: boolean): Promise<{ sessionCookie: string, options: any } | undefined> {
        const expiresIn = sessionOnly ? sessionCookieDuration.SHORT : sessionCookieDuration.LONG;

        try {
            const sessionCookie = await firebaseAuthService.sessionCookies.createSessionCookie(userIdToken, expiresIn);
            const options: CookieOptions = {
                maxAge: sessionOnly ? undefined : expiresIn,
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                path: "/",
                sameSite: "strict"
            };

            return { sessionCookie, options };
        } catch (err: any) {
            handleFirebaseError(err);
        }
    }
};