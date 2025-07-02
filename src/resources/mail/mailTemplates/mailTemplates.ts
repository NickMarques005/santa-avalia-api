import { MailBaseParams, MailPasswordUpdatedParams, MailResetPasswordParams, MailVerifyAccountParams, MailWelcomeUserParams } from "../../../types/mail/MailTypes";

const getFirstName = (fullName: string) => {
    return fullName.split(' ')[0];
};

const SANTA_SOLID_COLOR = '#D23030';
const HIGHLIGHT_COLOR = '#E83A3A';

const getEmailBaseHTML = ({ mailContent, title }: MailBaseParams & { title: string }) => `
    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f4; padding: 40px 0;">
        <tr>
        <td align="center">
            <table width="600" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border-radius:8px; overflow:hidden;">
            
            <!-- Header como imagem -->
            <tr>
                <td style="padding: 0;">
                <img src="${process.env.SMTP_HEADER_BANNER_IMAGE}" alt="Banner Header" width="600" style="display: block; width: 100%; height: auto;" />
                </td>
            </tr>

            <!-- Título e logo -->
            <tr>
                <td align="center" style="padding: 20px;">
                <img src="${process.env.SMTP_SANTAAVALIA_LOGO_IMAGE}" alt="Santa Avalia Logo" width="70" height="70" style="display:block; margin: 0 auto 10px;" />
                <h1 style="color:#D23030; font-size: 22px; font-family: Arial, sans-serif; margin: 10px 0 0;">${title}</h1>
                </td>
            </tr>

            <!-- Conteúdo principal -->
            <tr>
                <td style="padding: 30px; color: #333333; font-family: Arial, sans-serif; font-size: 16px; line-height: 1.6;">
                ${mailContent}
                </td>
            </tr>

            <!-- Footer como imagem -->
            <tr>
                <td style="padding: 0;">
                <img src="${process.env.SMTP_FOOTER_BANNER_IMAGE}" alt="Banner Footer" width="600" style="display: block; width: 100%; height: auto;" />
                </td>
            </tr>

            <!-- Rodapé com logo Unisanta -->
            <tr>
                <td align="center" style="padding: 20px;">
                <img src="${process.env.SMTP_UNISANTA_LOGO_IMAGE}" alt="Unisanta Logo" width="45" height="45" style="display:block; margin: 0 auto 12px;" />
                <div style="color: #999999; font-size: 12px; font-family: Arial, sans-serif;">
                    © 2025 <strong>Santa Avalia</strong>. Todos os direitos reservados.
                </div>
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
        subject: 'Redefinição de senha - Santa Avalia',
        html: getEmailBaseHTML({
            title: 'Redefinição de Senha',
            mailContent: `
        <h2 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Recebemos uma solicitação para redefinir sua senha de acesso à plataforma <strong>Santa Avalia</strong>.</p>
        <p>Para garantir a segurança da sua conta, clique no botão abaixo e escolha uma nova senha:</p>
        <div style="display: flex; margin: 20px 0; justify-content:center;">
            ${getCTAButton(resetLink, 'Redefinir Senha')}
        </div>
        <p style="color: #777; font-size: 0.95em;">Se você não solicitou essa redefinição, desconsidere este e-mail. Nenhuma alteração será feita sem sua ação.</p>
        `
        })
    }),

    verifyAccount: ({ name, verifyLink }: MailVerifyAccountParams) => ({
        subject: 'Confirmação de e-mail - Santa Avalia',
        html: getEmailBaseHTML({
            title: 'Verifique sua Conta',
            mailContent: `
        <h2 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Estamos muito felizes em ter você com a gente!</p>
        <p>Para começar a utilizar a plataforma <strong>Santa Avalia</strong>, confirme seu endereço de e-mail clicando no botão abaixo:</p>
        <div style="display: flex; margin: 20px 0; justify-content:center;">
            ${getCTAButton(verifyLink, 'Verificar Conta')}
        </div>
        <p>Esse processo ajuda a manter a segurança e autenticidade da sua conta.</p>
        <p style="color: #777; font-size: 0.95em;">Se você não realizou este cadastro, ignore este e-mail.</p>
        `
        })
    }),

    welcomeUser: ({ name }: MailWelcomeUserParams) => ({
        subject: 'Seja bem-vindo ao Santa Avalia!',
        html: getEmailBaseHTML({
            title: 'Conta Verificada com Sucesso!',
            mailContent: `
        <h2 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Sua conta foi verificada com sucesso e agora está pronta para uso.</p>
        <p>A plataforma <strong>Santa Avalia</strong> foi desenvolvida para tornar sua experiência com avaliações, eventos e projetos muito mais prática e integrada.</p>
        <p>Explore todas as funcionalidades disponíveis e aproveite ao máximo os recursos oferecidos.</p>
        <p style="margin: 25px 0; text-align: center;">
            <a href="${process.env.FRONTEND_BASE_URL}" target="_blank" style="display:inline-block; background-color:${HIGHLIGHT_COLOR}; color:white; padding: 12px 24px; text-decoration:none; font-weight:bold; border-radius:5px;">Acessar Plataforma</a>
        </p>
        <p>Seja muito bem-vindo(a)! Estamos à disposição para o que precisar.</p>
        `
        })
    }),

    passwordUpdated: ({ name }: MailPasswordUpdatedParams) => ({
        subject: 'Senha atualizada com sucesso - Santa Avalia',
        html: getEmailBaseHTML({
            title: 'Senha Atualizada',
            mailContent: `
        <h2 style="color: ${HIGHLIGHT_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Confirmamos que sua senha foi alterada com sucesso.</p>
        <p>Essa ação foi realizada com segurança e agora você pode acessar sua conta normalmente utilizando a nova senha cadastrada.</p>
        <p style="color: #777; font-size: 0.95em;">Caso você não reconheça essa alteração, entre em contato com nossa equipe imediatamente através do canal de suporte.</p>
        `
        })
    })
};