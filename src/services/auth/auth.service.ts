import { UserRecord } from "firebase-admin/lib/auth/user-record";
import {
    createVerificationAccountToken, deleteVerificationToken,
    findVerificationAccountToken, findVerificationAccountTokenByUserId
} from "../../repositories/auth/verificationToken.repository";
import * as userRepository from "../../repositories/user/user.repository";
import { firebaseAuthService } from "../../resources/firebase";
import { verifyAccountMailService } from "../../resources/mail";
import { UserCredentials } from "../../types/user/credentials";
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError, UnprocessableEntityError } from "../../utils/errors";
import { handleFirebaseError } from "../../utils/handlers/response/errors/firebaseErrorHandler";
import { sessionCookieDuration } from "../../utils/cookies/cookieDuration";
import { CookieOptions } from "express";
import { UserRoleType } from "../../types/user/role";
import { checkUserRole, validateInstitutionalUser, verifyRole } from "../../utils/user/verifyRole";
import { ProviderType, Request_Body_SSO } from "../../types/provider/ProviderTypes";

// =============================
// Serviços de Cadastro de Usuário
// =============================
const signUp = {
    /**
     * Cadastra novo usuário com email/senha (Firebase + Banco de dados) e envia e-mail de verificação
     */
    async execute(credentials: UserCredentials): Promise<void> {
        const { name, email, password, role } = credentials;

        // Verificar existência no banco
        const existingUser = await userRepository.findUserByEmail(email);
        if (existingUser) throw new UnprocessableEntityError("Esse E-mail já está em uso!");

        // Verificar se já existe no Firebase
        try {
            await firebaseAuthService.userManagement.getUserByEmail(email);
            throw new BadRequestError("Esse E-mail já está registrado no Firebase!");
        } catch (error) {
            if ((error as any).code !== 'auth/user-not-found') handleFirebaseError(error);
        }

        // Criar no Firebase
        let firebaseUser: UserRecord;
        try {
            firebaseUser = await firebaseAuthService.userManagement.createUser(email, password);
        } catch (error) {
            handleFirebaseError(error);
            return;
        }

        // Criar no banco
        const newUser = await userRepository.createUser({
            uid: firebaseUser.uid,
            name,
            email,
            role,
            provider: "password",
            isEmailVerified: false
        });

        // Gerar token de verificação
        const verifyAccountToken = await createVerificationAccountToken(newUser._id.toString());

        // Enviar e-mail de verificação
        try {
            await verifyAccountMailService({
                name,
                email,
                role,
                verifyLink: `${process.env.FRONTEND_BASE_URL}/auth/verificar-conta?token=${verifyAccountToken}`
            });
        } catch (err) {
            console.error(err);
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
            throw new BadRequestError("Token expirado. Solicite um novo e-mail de verificação.");
        }

        const user = await userRepository.findUserById(tokenRecord.userId.toString());
        if (!user) throw new NotFoundError("Usuário não encontrado.");
        if (user.isEmailVerified) {
            await deleteVerificationToken(token);
            throw new ConflictError("Sua conta já foi verificada.");
        }

       // Atualiza a verificação de email no mongo 
        user.isEmailVerified = true;
        await user.save();

        // Atualiza a verificação de email no Firebase
        await firebaseAuthService.userManagement.updateUserFields(user.uid, { emailVerified: true});

        // Exclui o token de verificação
        await deleteVerificationToken(token);
    },
    /**
     * Reenvia a verificação de conta por e-mail
     */
    async resendAccountVerification(email: string): Promise<{ canResend: boolean; secondsLeft?: number }> {
        if (!email) throw new BadRequestError("E-mail não informado.");

        const user = await userRepository.findUserByEmail(email);
        if (!user) throw new NotFoundError("Usuário não encontrado.");

        if (user.isEmailVerified) {
            throw new ConflictError("Essa conta já foi verificada. Faça login normalmente.");
        }

        const existingToken = await findVerificationAccountTokenByUserId(user._id.toString());

        if (existingToken) {
            const now = new Date();
            const diffInSeconds = Math.floor((now.getTime() - existingToken.createdAt.getTime()) / 1000);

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
            await verifyAccountMailService({
                name: user.name,
                email: user.email,
                role: user.role,
                verifyLink: `${process.env.FRONTEND_BASE_URL}/auth/verificar-conta?token=${newToken}`
            });
        } catch (err) {
            console.error(err);
            throw new BadRequestError("Erro ao tentar enviar o e-mail de verificação. Tente novamente mais tarde.");
        }

        const secondsLeftToResend = 60;

        return { canResend: true, secondsLeft: secondsLeftToResend };
    }
};

// =============================
// Serviços de Login / Sessão
// =============================
const login = {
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
                await verifyAccountMailService({
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    verifyLink: `${process.env.FRONTEND_BASE_URL}/verificar-conta?token=${token}`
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

// =============================
// Serviços de SSO (Google / Microsoft)
// =============================
const singleSignOn = {
    /**
     * Autentica (ou cria) o usuário no banco com base nos dados do Firebase (SSO)
     */
    async executeSignUp ({ credentials, idToken, userRole }: Request_Body_SSO): Promise<{ sessionCookie: string, options: any }> {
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

        // Verificação do token de verificação
        const decodedToken = await firebaseAuthService.customToken.verify(idToken);
    
        const isInstitutionalUser = validateInstitutionalUser(email, userRole);
        if (!isInstitutionalUser) {
            if(process.env.NODE_ENV == "production")
            {
                throw new UnauthorizedError("E-mails de administradores e gerentes devem ser institucionais (@unisanta.br).");
            }
            else{
                console.log("(TESTE) Este e-mail não é institucional! Para ser logado como gerente e administrador é necessário que seja um e-mail institucional autorizado @unisanta.br");
            }
        }

        let user = await userRepository.findUserByEmail(email);

        if (!user) {
            user = await userRepository.createUser({
                email,
                name,
                uid,
                role: userRole,
                provider: decodedToken.firebase.sign_in_provider as ProviderType,
                avatar: avatar || "",
                isEmailVerified: true
            });
        }

        // Cria a sessão do usuário autenticado por SSO:
        const session = await authService.login.createSession(idToken);

        if (!session) {
            throw new BadRequestError("Erro ao criar sessão.");
        }

        const { sessionCookie, options } = session;
        return { sessionCookie, options };
    },
    async executeSignIn ({ credentials, idToken, userRole }: Request_Body_SSO): Promise<{ sessionCookie: string, options: any }> { 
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

        // Verificação do Token de autenticação
        const decodedToken = await firebaseAuthService.customToken.verify(idToken);
    
        const isInstitutionalUser = validateInstitutionalUser(email, userRole);
        if (!isInstitutionalUser) {
            if(process.env.NODE_ENV == "production")
            {
                throw new UnauthorizedError("E-mails de administradores e gerentes devem ser institucionais (@unisanta.br).");
            }
            else{
                console.log("(TESTE) Este e-mail não é institucional! Para ser logado como gerente e administrador é necessário que seja um e-mail institucional autorizado @unisanta.br");
            }
        }

        let user = await userRepository.findUserByEmail(email);

        if (!user) {
            throw new NotFoundError("Usuário não encontrado");
        }

        // Cria a sessão do usuário autenticado por SSO:
        const session = await authService.login.createSession(idToken);

        if (!session) {
            throw new BadRequestError("Erro ao criar sessão.");
        }

        const { sessionCookie, options } = session;
        return { sessionCookie, options };
    }
};

// =============================
// Serviço principal exportado
// =============================
export const authService = {
    signUp,
    login,
    singleSignOn
};