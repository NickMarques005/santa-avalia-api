import { MailBaseParams, MailPasswordUpdatedParams, MailResetPasswordParams, MailVerifyAccountParams, MailWelcomeUserParams } from "../../../types/mail/MailTypes";

const getFirstName = (fullName: string) => {
    return fullName.split(' ')[0];
};

const SANTA_SOLID_COLOR = '#AB1F1F';
const HIGHLIGHT_COLOR = '#E83A3A';

const getEmailBaseHTML = ({ mailContent }: MailBaseParams) => `
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f4; padding: 40px 0;">
        <tr>
            <td align="center">
                <table width="600" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border-radius:8px; overflow:hidden;">
                    <tr>
                        <td align="center" style="background-color: ${SANTA_SOLID_COLOR}; padding: 30px;">
                            <img src="${process.env.SMTP_EMAIL_IMAGE}" alt="Santa Avalia Icon" width="80" height="80" style="display:block; outline:none; border:none; text-decoration:none;" />
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 30px; color: #333333; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; font-size: 16px; line-height: 1.5;">
                        ${mailContent}
                        </td>
                        </tr>
                    <tr>
                        <td align="center" style="background-color:#fafafa; padding: 20px; font-size: 12px; color: #999999; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
                            © ${new Date().getFullYear()} Santa Avalia. Todos os direitos reservados.
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
`;

const getCTAButton = (url: string, text: string) => `
    <table cellspacing="0" cellpadding="0">
        <tr>
            <td align="center" bgcolor="${HIGHLIGHT_COLOR}" style="border-radius: 5px;">
                <a href="${url}" target="_blank" style="display:inline-block; padding:12px 25px; font-family: Arial, sans-serif; font-size: 16px; color: #ffffff; text-decoration: none; font-weight: bold;">
                    ${text}
                </a>
            </td>
        </tr>
    </table>
`;

export const mailTemplates = {
    resetPassword: ({ name, resetLink }: MailResetPasswordParams) => ({
        subject: 'Redefinição de Senha - Santa Avalia',
        html: getEmailBaseHTML({
        mailContent: `
            <h2 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}!</h2>
            <p>Você solicitou a redefinição da sua senha. Clique no botão abaixo para criar uma nova senha:</p>
            <div style="margin: 20px 0;">${getCTAButton(resetLink, 'Redefinir Senha')}</div>
            <p style="font-size: 0.9em; color: #777;">Se você não solicitou esta ação, ignore este e-mail.</p>
        `
        })
    }),

    verifyAccount: ({ name, verifyLink }: MailVerifyAccountParams) => ({
        subject: 'Verifique seu e-mail - Santa Avalia',
        html: getEmailBaseHTML({
        mailContent: `
            <h2 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}!</h2>
            <p>Bem-vindo(a) ao <strong>Santa Avalia</strong>!</p>
            <p>Para concluir seu cadastro, clique no botão abaixo:</p>
            <div style="margin: 20px 0;">${getCTAButton(verifyLink, 'Verificar Conta')}</div>
            <p style="font-size: 0.9em; color: #777;">Se você não realizou esse cadastro, ignore este e-mail.</p>
        `
        })
    }),

    welcomeUser: ({ name }: MailWelcomeUserParams) => ({
        subject: 'Conta verificada - Santa Avalia',
        html: getEmailBaseHTML({
        mailContent: `
            <h2 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}!</h2>
            <p>Sua conta foi verificada com sucesso e está pronta para uso.</p>
            <p>Agora você pode acessar o <strong>Santa Avalia</strong> e explorar todas as funcionalidades disponíveis.</p>
            <p>Seja bem-vindo(a)!</p>
        `
        })
    }),

    passwordUpdated: ({ name }: MailPasswordUpdatedParams) => ({
        subject: 'Senha atualizada com sucesso - Santa Avalia',
        html: getEmailBaseHTML({
        mailContent: `
            <h2 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}!</h2>
            <p>Sua senha foi atualizada com sucesso.</p>
            <p>Se você não realizou essa alteração, entre em contato imediatamente conosco.</p>
        `
        })
    })
};