import { SOCIAL_MEDIA_APP_URLS } from "@utils/urls/socialMediaUrls";
import {
  MailAccountDeactivatedParams,
  MailAccountReactivationLinkParams,
  MailAccountReactivationRequestParams,
  MailAccountRestoredParams,
  MailBaseParams,
  MailEventInviteParams,
  MailEventJoinRequestParams,
  MailPasswordUpdatedParams,
  MailRequestRejectedParams,
  MailResetPasswordParams,
  MailVerifyAccountParams,
  MailWelcomeUserParams,
} from "../../../types/mail/mail.types";

const getFirstName = (fullName: string) => fullName.split(" ")[0];

const CURRENT_YEAR = new Date().getFullYear();
const SANTA_SOLID_COLOR = "#D23030";
const HIGHLIGHT_COLOR = "#f33939";
const DARK_COLOR = "#333333";

// Links configuráveis — substitua os valores vazios pelos links definitivos
const SUPPORT_LINK = "";
const FOOTER_LINK_INSTAGRAM = SOCIAL_MEDIA_APP_URLS.INSTAGRAM;
const FOOTER_LINK_FACEBOOK = SOCIAL_MEDIA_APP_URLS.FACEBOOK;
const FOOTER_LINK_LINKEDIN = SOCIAL_MEDIA_APP_URLS.LINKEDIN;

const FOOTER_APP_DESCRIPTION =
  "Facilitando a organização de eventos com praticidade e segurança";

const FOOTER_BG = "#a82b2b";

// Paths de ícones (estilo Feather Icons, viewBox 0 0 24 24)

const PATH_INSTAGRAM = `
  <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/>
  <circle cx="12" cy="12" r="4.5"/>
  <circle cx="17.5" cy="6.5" r="1" fill="#ffffff" stroke="none"/>
`;

const PATH_FACEBOOK = `
  <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>
`;

const PATH_LINKEDIN = `
  <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/>
  <rect x="2" y="9" width="4" height="12"/>
  <circle cx="4" cy="4" r="2"/>
`;

const PATH_HEADSET = `
  <path d="M3 18v-6a9 9 0 0 1 18 0v6"/>
  <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/>
  <path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>
`;

// Ícone social: círculo semi-transparente (dark mode) + ícone branco via nested SVG
const makeSocialIcon = (href: string, iconPath: string) => `
  <a href="${href}" target="_blank" style="display: inline-block; text-decoration: none; line-height: 0;">
    <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34" style="display:block;">
      <circle cx="17" cy="17" r="17" fill="rgba(255,255,255,0.15)"/>
      <svg x="7" y="7" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        ${iconPath}
      </svg>
    </svg>
  </a>
`;

// Ícone de headset: círculo vermelho sólido + ícone branco
const svgHeadset = `
  <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40" style="display:block;">
    <circle cx="20" cy="20" r="20" fill="${SANTA_SOLID_COLOR}"/>
    <svg x="10" y="10" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      ${PATH_HEADSET}
    </svg>
  </svg>
`;

// Componentes reutilizáveis

const getCTAButton = (url: string, text: string) => `
  <table cellspacing="0" cellpadding="0">
    <tr>
      <td align="center" bgcolor="${HIGHLIGHT_COLOR}" style="border-radius: 999px;">
        <a href="${url}" target="_blank" style="display:inline-block; padding:12px 25px; font-family: Arial, sans-serif; font-size: 16px; color: #ffffff; text-decoration: none; font-weight: 500;">
          ${text}
        </a>
      </td>
    </tr>
  </table>
`;

export const getSupportBlock = (
  title = "Precisa de ajuda?",
  description = "Nossa equipe está à disposição para te ajudar.",
) => `
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f2f2f2; border-radius: 8px;">
    <tr>
      <td style="padding: 16px 20px;">
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td width="44" valign="middle" style="padding-right: 14px;">
              ${svgHeadset}
            </td>
            <td valign="middle">
              <div style="font-family: Arial, sans-serif; font-weight: 500; font-size: 14px; color: #333333; margin-bottom: 4px;">${title}</div>
              <div style="font-family: Arial, sans-serif; font-size: 13px; color: #999999;">${description}</div>
            </td>
            <td align="right" valign="middle" style="padding-left: 16px;">
              <a href="${SUPPORT_LINK}" target="_blank" style="display: inline-block; padding: 9px 18px; font-family: Arial, sans-serif; font-size: 13px; font-weight: 500; color: ${SANTA_SOLID_COLOR}; text-decoration: none; border: 1.5px solid ${SANTA_SOLID_COLOR}; border-radius: 999px; white-space: nowrap; background-color: transparent;">
                Entrar em contato
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
`;

const getEmailFooter = () => `
  <tr>
    <td style="padding: 24px 30px 16px; background-color: ${FOOTER_BG}; border-top: 1px solid #650b0b;">
      <table width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <!-- Ícone do app + informações da marca -->
          <td valign="middle">
            <table cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td valign="middle" style="padding-right: 12px;">
                  <img
                    src="${process.env.MAIL_FOOTER_ROUNDED_APP_ICON}"
                    alt="Santa Avalia"
                    width="50"
                    height="50"
                    style="display: block; border-radius: 12px;"
                  />
                </td>
                <td valign="middle">
                  <div style="font-family: Arial, sans-serif; font-weight: 500; font-size: 15px; color: #ffffff; margin-bottom: 3px;">Santa Avalia</div>
                  <div style="font-family: Arial, sans-serif; font-size: 12px; color: rgba(255,255,255,0.75); line-height: 1.5; max-width: 220px;">${FOOTER_APP_DESCRIPTION}</div>
                </td>
              </tr>
            </table>
          </td>

          <!-- Ícones de redes sociais (dark mode) -->
          <td align="right" valign="middle">
            <table cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="padding-left: 8px;">
                  ${makeSocialIcon(FOOTER_LINK_INSTAGRAM, PATH_INSTAGRAM)}
                </td>
                <td style="padding-left: 8px;">
                  ${makeSocialIcon(FOOTER_LINK_FACEBOOK, PATH_FACEBOOK)}
                </td>
                <td style="padding-left: 8px;">
                  ${makeSocialIcon(FOOTER_LINK_LINKEDIN, PATH_LINKEDIN)}
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>

  <!-- Copyright (dark mode) -->
  <tr>
    <td align="center" style="padding: 12px 30px 20px; background-color: ${FOOTER_BG};">
      <div style="font-family: Arial, sans-serif; font-size: 12px; color: rgba(255,255,255,0.65);">
        © ${CURRENT_YEAR} <strong style="color: rgba(255,255,255,0.7);">Santa Avalia</strong>. Todos os direitos reservados.
      </div>
    </td>
  </tr>
`;

const getEmailBaseHTML = ({
  mailContent,
  title,
}: MailBaseParams & { title: string }) => `
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f4; padding: 40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff; border-radius:8px; overflow:hidden;">

          <!-- Header com banner -->
          <tr>
            <td style="padding: 0; text-align: center;">
              <img src="${process.env.MAIL_HEADER_BANNER_IMAGE}" alt="Banner Header" width="600" style="display: block; width: 100%; height: auto;" />
            </td>
          </tr>

          <!-- Título com divider -->
          <tr>
            <td align="center" style="padding-top: 20px;">
              <h1 style="color: ${HIGHLIGHT_COLOR}; font-size: 22px; font-family: Arial, sans-serif; margin: 10px 0 0;">${title}</h1>
              <div style="height: 1px; background-color: #e0e0e0; width: 80%; margin: 20px auto 0;"></div>
            </td>
          </tr>

          <!-- Conteúdo principal -->
          <tr>
            <td style="padding: 30px; color: #333333; font-family: Arial, sans-serif; font-size: 16px; line-height: 1.6;">
              ${mailContent}
            </td>
          </tr>

          <!-- Divider + bloco de suporte -->
          <tr>
            <td style="padding: 0 30px 24px;">
              <div style="height: 1px; background-color: #e0e0e0; width: 100%; margin-bottom: 20px;"></div>
              ${getSupportBlock()}
            </td>
          </tr>

          <!-- Footer estruturado -->
          ${getEmailFooter()}

        </table>
      </td>
    </tr>
  </table>
`;

export const mailTemplates = {
  resetPassword: ({ name, resetLink }: MailResetPasswordParams) => ({
    subject: "Redefinição de senha - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Redefinição de Senha",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Recebemos uma solicitação para redefinir sua senha de acesso à plataforma <strong>Santa Avalia</strong>.</p>
        <p>Para garantir a segurança da sua conta, clique no botão abaixo e escolha uma nova senha:</p>
        <div style="display: flex; margin: 20px 0; justify-content:center;">
            ${getCTAButton(resetLink, "Redefinir Senha")}
        </div>
        <p style="color: #777; font-size: 0.95em;">Se você não solicitou essa redefinição, desconsidere este e-mail. Nenhuma alteração será feita sem sua ação.</p>
        `,
    }),
  }),

  verifyAccount: ({ name, verifyLink }: MailVerifyAccountParams) => ({
    subject: "Confirmação de e-mail - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Verifique sua Conta",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Estamos muito felizes em ter você com a gente!</p>
        <p>Para começar a utilizar a plataforma <strong>Santa Avalia</strong>, confirme seu endereço de e-mail clicando no botão abaixo:</p>
        <div style="display: flex; margin: 20px 0; justify-content:center;">
            ${getCTAButton(verifyLink, "Verificar Conta")}
        </div>
        <p>Esse processo ajuda a manter a segurança e autenticidade da sua conta.</p>
        <p style="color: #777; font-size: 0.95em;">Se você não realizou este cadastro, ignore este e-mail.</p>
        `,
    }),
  }),

  welcomeUser: ({ name }: MailWelcomeUserParams) => ({
    subject: "Seja bem-vindo ao Santa Avalia!",
    html: getEmailBaseHTML({
      title: "Conta Verificada com Sucesso!",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Sua conta foi verificada com sucesso e agora está pronta para uso.</p>
        <p>A plataforma <strong>Santa Avalia</strong> foi desenvolvida para tornar sua experiência com avaliações, eventos e projetos muito mais prática e integrada.</p>
        <p>Explore todas as funcionalidades disponíveis e aproveite ao máximo os recursos oferecidos.</p>
        <p style="margin: 25px 0; text-align: center;">
            <a href="${
              process.env.FRONTEND_BASE_URL
            }" target="_blank" style="display:inline-block; background-color:${HIGHLIGHT_COLOR}; color:white; padding: 12px 24px; text-decoration:none; font-weight:500; border-radius:999px;">Acessar Plataforma</a>
        </p>
        <p>Seja muito bem-vindo(a)! Estamos à disposição para o que precisar.</p>
        `,
    }),
  }),

  passwordUpdated: ({ name }: MailPasswordUpdatedParams) => ({
    subject: "Senha atualizada com sucesso - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Senha Atualizada",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Confirmamos que sua senha foi alterada com sucesso.</p>
        <p>Por segurança, todos os dispositivos foram desconectados. Para voltar a acessar sua conta, entre novamente utilizando a nova senha cadastrada.</p>
        <p style="color: #777; font-size: 0.95em;">Caso você não reconheça essa alteração, entre em contato com nossa equipe imediatamente através do canal de suporte.</p>
        `,
    }),
  }),

  accountDeactivated: ({ name }: MailAccountDeactivatedParams) => ({
    subject: "Conta desativada - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Conta Desativada",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Informamos que sua conta na plataforma <strong>Santa Avalia</strong> foi desativada por um administrador.</p>
        <p>Enquanto sua conta estiver desativada, o acesso à plataforma ficará suspenso.</p>
        <p style="color: #777; font-size: 0.95em;">Caso acredite que isso foi um engano ou queira mais informações, entre em contato com a equipe responsável para regularizar sua situação.</p>
        `,
    }),
  }),

  accountRestored: ({ name }: MailAccountRestoredParams) => ({
    subject: "Conta restaurada - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Conta Restaurada",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Sua conta na plataforma <strong>Santa Avalia</strong> foi restaurada com sucesso por um administrador.</p>
        <p>Agora você pode acessar normalmente todos os recursos disponíveis na plataforma.</p>
        <p style="margin: 25px 0; text-align: center;">
            ${getCTAButton(process.env.FRONTEND_BASE_URL!, "Acessar Plataforma")}
        </p>
        <p style="color: #777; font-size: 0.95em;">Caso tenha alguma dúvida, nossa equipe está à disposição para ajudá-lo.</p>
        `,
    }),
  }),

  eventInvite: ({
    name,
    eventName,
    invitedByName,
    respondUrl,
  }: MailEventInviteParams) => ({
    subject: `Convite para o evento "${eventName}" - Santa Avalia`,
    html: getEmailBaseHTML({
      title: "Convite para Evento",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p><strong>${invitedByName}</strong> convidou você para participar do evento <strong>${eventName}</strong> na plataforma Santa Avalia.</p>
        <p>Clique no botão abaixo para aceitar ou recusar o convite:</p>
        <div style="display: flex; margin: 20px 0; justify-content:center;">
            ${getCTAButton(respondUrl, "Ver Convite")}
        </div>
        <p style="color: #777; font-size: 0.95em;">Se você não conhece este evento, pode ignorar este e-mail com segurança.</p>
        `,
    }),
  }),

  eventJoinRequest: ({
    organizerName,
    requesterName,
    eventName,
    respondUrl,
  }: MailEventJoinRequestParams) => ({
    subject: `Nova solicitação de entrada em "${eventName}" - Santa Avalia`,
    html: getEmailBaseHTML({
      title: "Solicitação de Entrada no Evento",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(organizerName)}!</h2>
        <p><strong>${requesterName}</strong> solicitou participar do evento <strong>${eventName}</strong>.</p>
        <p>Acesse a plataforma para aprovar ou recusar a solicitação:</p>
        <div style="display: flex; margin: 20px 0; justify-content:center;">
            ${getCTAButton(respondUrl, "Ver Solicitação")}
        </div>
        `,
    }),
  }),

  accountReactivationLink: ({
    name,
    reactivationLink,
  }: MailAccountReactivationLinkParams) => ({
    subject: "Reativação de conta - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Solicitação de Reativação de Conta",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Recebemos uma solicitação para reativar sua conta na plataforma <strong>Santa Avalia</strong>.</p>
        <p>Para confirmar sua intenção, clique no botão abaixo. O link é válido por <strong>24 horas</strong>.</p>
        <div style="display: flex; margin: 20px 0; justify-content:center;">
            ${getCTAButton(reactivationLink, "Confirmar Reativação")}
        </div>
        <p style="color: #777; font-size: 0.95em;">Se você não solicitou a reativação desta conta, ignore este e-mail com segurança.</p>
        `,
    }),
  }),

  accountReactivationRequest: ({
    name,
  }: MailAccountReactivationRequestParams) => ({
    subject: "Solicitação de reativação recebida - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Solicitação Enviada ao Administrador",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Sua solicitação de reativação de conta foi recebida e está aguardando análise de um administrador.</p>
        <p>Assim que sua solicitação for processada, você receberá um novo e-mail informando o resultado.</p>
        <p style="color: #777; font-size: 0.95em;">Caso tenha alguma dúvida, entre em contato com a equipe responsável.</p>
        `,
    }),
  }),

  requestRejected: ({
    name,
    requestTitle,
    rejectionReason,
  }: MailRequestRejectedParams) => ({
    subject: "Solicitação recusada - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Solicitação Recusada",
      mailContent: `
        <h2 style="color: ${DARK_COLOR};">Olá, ${getFirstName(name)}!</h2>
        <p>Informamos que sua solicitação <strong>"${requestTitle}"</strong> foi analisada e não pôde ser aprovada.</p>
        <p><strong>Motivo informado pelo administrador:</strong></p>
        <blockquote style="border-left: 4px solid #e0e0e0; margin: 10px 0; padding: 10px 16px; color: #555; font-style: italic;">
          ${rejectionReason}
        </blockquote>
        <p style="color: #777; font-size: 0.95em;">Caso acredite que houve um engano ou queira mais informações, entre em contato com a equipe responsável.</p>
        `,
    }),
  }),
};
