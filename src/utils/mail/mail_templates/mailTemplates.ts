import { UserRoleType } from "../../../types/user/role";

const getFirstName = (fullName: string) => {
    return fullName.split(' ')[0];
};

interface ResetPasswordParams {
    name: string;
    resetLink: string;
}

interface VerifyAccountParams {
    name: string;
    OTP: string;
    role: UserRoleType;
}

interface GenericOTP {
    name: string;
    OTP: string;
}

interface GenericName {
    name: string;
}

const RED_GRADIENT = 'linear-gradient(135deg, #B71C1C, #D32F2F)';
const HIGHLIGHT_COLOR = '#D32F2F';

export const mailTemplates = {
    resetPassword: ({ name, resetLink }: ResetPasswordParams) => ({
        subject: 'Redefinição de Senha - Santa Avalia',
        html: `
        <div style="font-family: Arial, sans-serif; color: #333;">
            <div style="background: ${RED_GRADIENT}; padding: 10px; text-align: center;">
                <img src="https://i.imgur.com/z1Q5Z3s.png" style="height: 100px; width: 100px; border-radius: 50%;">
            </div>
            <div style="padding: 20px;">
                <p>Olá, ${getFirstName(name)},</p>
                <p>Você solicitou a redefinição da sua senha. Clique no link abaixo para criar uma nova senha:</p>
                <a href="${resetLink}" style="display: inline-block; background-color: ${HIGHLIGHT_COLOR}; color: #fff; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Redefinir Senha</a>
            </div>
        </div>
        `,
    }),

    verifyAccount: ({ name, OTP }: VerifyAccountParams) => ({
        subject: 'Verifique seu e-mail - Santa Avalia',
        html: `
        <div style="font-family: Arial, sans-serif; color: #333;">
            <div style="background: ${RED_GRADIENT}; padding: 10px; text-align: center;">
                <img src="https://i.imgur.com/z1Q5Z3s.png" style="height: 100px; width: 100px; border-radius: 50%;">
            </div>
            <div style="padding: 20px;">
                <h1 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}</h1>
                <p>Bem-vindo(a) ao Santa Avalia!</p>
                <p>Digite o código abaixo na aplicação para verificar sua conta:</p>
                <div style="margin: 30px 0; text-align: center;">
                    <span style="background-color: #F0F0F0; border-radius: 5px; font-size: 35px; padding: 10px 20px; font-weight: bold; letter-spacing: 3px;">${OTP}</span>
                </div>
            </div>
        </div>
        `,
    }),

    renewOTP: ({ name, OTP }: GenericOTP) => ({
        subject: 'Renovação de Código - Santa Avalia',
        html: `
        <div style="font-family: Arial, sans-serif; color: #333;">
            <div style="background: ${RED_GRADIENT}; padding: 10px; text-align: center;">
                <img src="https://i.imgur.com/z1Q5Z3s.png" style="height: 100px; width: 100px; border-radius: 50%;">
            </div>
            <div style="padding: 20px;">
                <h1 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}</h1>
                <p>Estamos enviando este e-mail com um novo código de verificação:</p>
                <div style="margin: 30px 0; text-align: center;">
                    <span style="background-color: #F0F0F0; border-radius: 5px; font-size: 35px; padding: 10px 20px; font-weight: bold; letter-spacing: 3px;">${OTP}</span>
                </div>
            </div>
        </div>
        `,
    }),

    welcomeUser: ({ name }: GenericName) => ({
        subject: 'Conta verificada - Santa Avalia',
        html: `
        <div style="font-family: Arial, sans-serif; color: #333;">
            <div style="background: ${RED_GRADIENT}; padding: 10px; text-align: center;">
            <img src="https://i.imgur.com/z1Q5Z3s.png" style="height: 100px; width: 100px; border-radius: 50%;">
            </div>
            <div style="padding: 20px;">
                <p style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}! Sua conta foi verificada com sucesso.</p>
                <p>Agora você já pode acessar e utilizar o Santa Avalia.</p>
                <p>Estamos aqui para garantir que tudo funcione perfeitamente!</p>
            </div>
        </div>
        `,
    }),

    passwordUpdated: ({ name }: GenericName) => ({
        subject: 'Senha atualizada com sucesso - Santa Avalia',
        html: `
        <div style="font-family: Arial, sans-serif; color: #333;">
            <div style="background: ${RED_GRADIENT}; padding: 10px; text-align: center;">
                <img src="https://i.imgur.com/z1Q5Z3s.png" style="height: 100px; width: 100px; border-radius: 50%;">
            </div>
            <div style="padding: 20px;">
                <h1 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}</h1>
                <p>Sua senha foi alterada com sucesso. Se não foi você, entre em contato conosco imediatamente.</p>
            </div>
        </div>
        `,
    }),
};