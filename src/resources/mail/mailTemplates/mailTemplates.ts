import { SOCIAL_MEDIA_APP_URLS } from "@utils/urls/socialMediaUrls";
import {
  MailAccountDeactivatedParams,
  MailAccountReactivationLinkParams,
  MailAccountReactivationRequestParams,
  MailAccountRestoredParams,
  MailBaseParams,
  MailEventInviteParams,
  MailPresentationFinishedParams,
  MailExternalEvaluatorInviteParams,
  MailExternalEvaluationCopyParams,
  MailExternalEvaluationReopenedParams,
  MailEventJoinRequestParams,
  MailPasswordUpdatedParams,
  MailRequestRejectedParams,
  MailResetPasswordParams,
  MailVerifyAccountParams,
  MailWelcomeUserParams,
} from "../../../types/mail/mail.types";

const getFirstName = (fullName: string) => fullName.split(" ")[0];

/** Texto digitado por usuário (nomes, respostas) dentro do HTML do e-mail. */
const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const CURRENT_YEAR = new Date().getFullYear();
const SANTA_SOLID_COLOR = "#D23030";
const HIGHLIGHT_COLOR = "#E0313B";
const DARK_COLOR = "#1F2937";
const TEXT_COLOR = "#4B5563";
const MUTED_COLOR = "#6B7280";
const SOFT_RED_BG = "#FDECEC";
const FONT = "Arial, Helvetica, sans-serif";

const FOOTER_LINK_INSTAGRAM = SOCIAL_MEDIA_APP_URLS.INSTAGRAM;
const FOOTER_LINK_FACEBOOK = SOCIAL_MEDIA_APP_URLS.FACEBOOK;
const FOOTER_LINK_LINKEDIN = SOCIAL_MEDIA_APP_URLS.LINKEDIN;

// Rotas públicas do frontend (ver santa-avalia/src/shared/constants/paths/main)
// Lido na chamada (não no import) porque config/environment resolve FRONTEND_BASE_URL em runtime.
const frontendUrl = (path: string) => `${process.env.FRONTEND_BASE_URL ?? ""}${path}`;
const CONTACT_PATH = "/ajuda/contato";
const HELP_PATH = "/ajuda";
const TERMS_PATH = "/termos-de-uso";
const PRIVACY_PATH = "/politica-de-privacidade";

const DEFAULT_FOOTER_REASON = "Você recebeu este e-mail porque possui uma conta no Santa Avalia.";
const EXTERNAL_FOOTER_REASON = "Você recebeu este e-mail porque foi convidado(a) para avaliar projetos no Santa Avalia.";

// Paths de ícones (estilo Feather Icons, viewBox 0 0 24 24)

const PATH_INSTAGRAM = `
  <rect x="2" y="2" width="20" height="20" rx="5" ry="5"/>
  <circle cx="12" cy="12" r="4.5"/>
  <circle cx="17.5" cy="6.5" r="1" fill="${MUTED_COLOR}" stroke="none"/>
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

// Ícone social: círculo contornado cinza + ícone cinza
const makeSocialIcon = (href: string, iconPath: string) => `
  <a href="${href}" target="_blank" style="display: inline-block; text-decoration: none; line-height: 0;">
    <svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36" style="display:block;">
      <circle cx="18" cy="18" r="17" fill="none" stroke="${MUTED_COLOR}" stroke-width="1.2"/>
      <svg x="9" y="9" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${MUTED_COLOR}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        ${iconPath}
      </svg>
    </svg>
  </a>
`;

// Ícone de headset: círculo rosado + ícone vermelho
const svgHeadset = `
  <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48" style="display:block;">
    <circle cx="24" cy="24" r="24" fill="${SOFT_RED_BG}"/>
    <svg x="13" y="13" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${SANTA_SOLID_COLOR}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      ${PATH_HEADSET}
    </svg>
  </svg>
`;

// Ícone ChevronRight (Lucide) alinhado ao texto do link
const svgChevronRight = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${SANTA_SOLID_COLOR}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" style="display: inline-block; vertical-align: -3px; margin-left: 2px;"><path d="m9 18 6-6-6-6"/></svg>`;

// Componentes reutilizáveis

const getCTAButton = (url: string, text: string) => `
  <table cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center" bgcolor="${HIGHLIGHT_COLOR}" style="border-radius: 8px;">
        <a href="${url}" target="_blank" style="display:inline-block; padding:14px 28px; font-family: ${FONT}; font-size: 16px; color: #ffffff; text-decoration: none; font-weight: 600; border-radius: 8px;">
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
  <!-- Card com borda fina + faixa vermelha de 4px à esquerda (célula própria, não border-left) -->
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 8px; overflow: hidden; border-collapse: separate;">
    <tr>
      <td width="4" bgcolor="${SANTA_SOLID_COLOR}" style="width: 4px; background-color: ${SANTA_SOLID_COLOR}; font-size: 0; line-height: 0;">&nbsp;</td>
      <td style="padding: 16px 20px;">
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td width="48" valign="top" style="padding-right: 16px;">
              ${svgHeadset}
            </td>
            <td valign="top">
              <div style="font-family: ${FONT}; font-weight: 600; font-size: 16px; line-height: 1.4; color: ${DARK_COLOR};">${title}</div>
              <div style="font-family: ${FONT}; font-size: 14px; line-height: 1.5; color: ${MUTED_COLOR}; margin-top: 4px;">${description}</div>
              <a href="${frontendUrl(CONTACT_PATH)}" target="_blank" style="display: inline-block; margin-top: 12px; font-family: ${FONT}; font-size: 14px; font-weight: 600; line-height: 16px; color: ${SANTA_SOLID_COLOR}; text-decoration: none;">
                Entrar em contato${svgChevronRight}
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
`;

const getEmailHeader = () => `
  <tr>
    <td style="padding: 20px 40px 16px;">
      <!-- Logo completa (ícone + nome); proporção 500x116 -->
      <img src="${process.env.MAIL_HEADER_LOGO_IMAGE}" alt="Santa Avalia" width="190" height="44" style="display: block; width: 190px; height: auto; border: 0;" />
    </td>
  </tr>
  <!-- Divider de largura total do card (fora do padding do header) -->
  <tr>
    <td style="height: 1px; line-height: 1px; font-size: 0; background-color: #D9DCE1;">&nbsp;</td>
  </tr>
`;

const footerLink = (path: string, text: string) =>
  `<a href="${frontendUrl(path)}" target="_blank" style="color: ${MUTED_COLOR}; text-decoration: underline;">${text}</a>`;

// Rodapé fora do card: redes sociais, motivo do envio, links legais e copyright
const getEmailFooter = (reason: string) => `
  <tr>
    <td align="center" style="padding: 32px 24px 8px;">
      <table cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td style="padding: 0 6px;">${makeSocialIcon(FOOTER_LINK_INSTAGRAM, PATH_INSTAGRAM)}</td>
          <td style="padding: 0 6px;">${makeSocialIcon(FOOTER_LINK_FACEBOOK, PATH_FACEBOOK)}</td>
          <td style="padding: 0 6px;">${makeSocialIcon(FOOTER_LINK_LINKEDIN, PATH_LINKEDIN)}</td>
        </tr>
      </table>
    </td>
  </tr>
  <tr>
    <td align="center" style="padding: 12px 24px 32px; font-family: ${FONT}; font-size: 13px; line-height: 1.8; color: ${MUTED_COLOR};">
      <div>${reason}</div>
      <div>
        ${footerLink(PRIVACY_PATH, "Política de privacidade")} &nbsp;·&nbsp;
        ${footerLink(TERMS_PATH, "Termos de uso")} &nbsp;·&nbsp;
        ${footerLink(HELP_PATH, "Central de ajuda")}
      </div>
      <div style="margin-top: 8px;">© ${CURRENT_YEAR} Santa Avalia. Todos os direitos reservados.</div>
    </td>
  </tr>
`;

const getEmailBaseHTML = ({
  mailContent,
  title,
  footerReason = DEFAULT_FOOTER_REASON,
}: MailBaseParams & { title: string; footerReason?: string }) => `
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F3F4F7; padding: 40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%;">
          <tr>
            <td>
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #ffffff; border: 1px solid #E5E7EB; border-radius: 16px;">
                ${getEmailHeader()}

                <!-- Título -->
                <tr>
                  <td style="padding: 32px 40px 0;">
                    <h1 style="color: ${DARK_COLOR}; font-size: 24px; line-height: 1.3; font-family: ${FONT}; font-weight: 500; margin: 0;">${title}</h1>
                  </td>
                </tr>

                <!-- Conteúdo principal -->
                <tr>
                  <td style="padding: 16px 40px 8px; color: ${TEXT_COLOR}; font-family: ${FONT}; font-size: 16px; line-height: 1.6;">
                    ${mailContent}
                  </td>
                </tr>

                <!-- Bloco de suporte -->
                <tr>
                  <td style="padding: 8px 40px 40px;">
                    ${getSupportBlock()}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          ${getEmailFooter(footerReason)}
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
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Recebemos uma solicitação para redefinir sua senha de acesso à plataforma <strong>Santa Avalia</strong>.</p>
        <p>Para garantir a segurança da sua conta, clique no botão abaixo e escolha uma nova senha:</p>
        <div style="margin: 28px 0;">
            ${getCTAButton(resetLink, "Redefinir Senha")}
        </div>
        <p style="color: #6B7280; font-size: 14px;">Se você não solicitou essa redefinição, desconsidere este e-mail. Nenhuma alteração será feita sem sua ação.</p>
        `,
    }),
  }),

  verifyAccount: ({ name, verifyLink }: MailVerifyAccountParams) => ({
    subject: "Confirmação de e-mail - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Verifique sua Conta",
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Estamos muito felizes em ter você com a gente!</p>
        <p>Para começar a utilizar a plataforma <strong>Santa Avalia</strong>, confirme seu endereço de e-mail clicando no botão abaixo:</p>
        <div style="margin: 28px 0;">
            ${getCTAButton(verifyLink, "Verificar Conta")}
        </div>
        <p>Esse processo ajuda a manter a segurança e autenticidade da sua conta.</p>
        <p style="color: #6B7280; font-size: 14px;">Se você não realizou este cadastro, ignore este e-mail.</p>
        `,
    }),
  }),

  welcomeUser: ({ name }: MailWelcomeUserParams) => ({
    subject: "Seja bem-vindo ao Santa Avalia!",
    html: getEmailBaseHTML({
      title: "Conta Verificada com Sucesso!",
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Sua conta foi verificada com sucesso e agora está pronta para uso.</p>
        <p>A plataforma <strong>Santa Avalia</strong> foi desenvolvida para tornar sua experiência com avaliações, eventos e projetos muito mais prática e integrada.</p>
        <p>Explore todas as funcionalidades disponíveis e aproveite ao máximo os recursos oferecidos.</p>
        <div style="margin: 28px 0;">
            ${getCTAButton(frontendUrl(""), "Acessar plataforma")}
        </div>
        <p>Seja muito bem-vindo(a)! Estamos à disposição para o que precisar.</p>
        `,
    }),
  }),

  passwordUpdated: ({ name }: MailPasswordUpdatedParams) => ({
    subject: "Senha atualizada com sucesso - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Senha Atualizada",
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Confirmamos que sua senha foi alterada com sucesso.</p>
        <p>Por segurança, todos os dispositivos foram desconectados. Para voltar a acessar sua conta, entre novamente utilizando a nova senha cadastrada.</p>
        <p style="color: #6B7280; font-size: 14px;">Caso você não reconheça essa alteração, entre em contato com nossa equipe imediatamente através do canal de suporte.</p>
        `,
    }),
  }),

  accountDeactivated: ({ name }: MailAccountDeactivatedParams) => ({
    subject: "Conta desativada - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Conta Desativada",
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Informamos que sua conta na plataforma <strong>Santa Avalia</strong> foi desativada por um administrador.</p>
        <p>Enquanto sua conta estiver desativada, o acesso à plataforma ficará suspenso.</p>
        <p style="color: #6B7280; font-size: 14px;">Caso acredite que isso foi um engano ou queira mais informações, entre em contato com a equipe responsável para regularizar sua situação.</p>
        `,
    }),
  }),

  accountRestored: ({ name }: MailAccountRestoredParams) => ({
    subject: "Conta restaurada - Santa Avalia",
    html: getEmailBaseHTML({
      title: "Conta Restaurada",
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Sua conta na plataforma <strong>Santa Avalia</strong> foi restaurada com sucesso por um administrador.</p>
        <p>Agora você pode acessar normalmente todos os recursos disponíveis na plataforma.</p>
        <div style="margin: 28px 0;">
            ${getCTAButton(frontendUrl(""), "Acessar plataforma")}
        </div>
        <p style="color: #6B7280; font-size: 14px;">Caso tenha alguma dúvida, nossa equipe está à disposição para ajudá-lo.</p>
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
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p><strong>${escapeHtml(invitedByName)}</strong> convidou você para participar do evento <strong>${escapeHtml(eventName)}</strong> na plataforma Santa Avalia.</p>
        <p>Clique no botão abaixo para aceitar ou recusar o convite:</p>
        <div style="margin: 28px 0;">
            ${getCTAButton(respondUrl, "Ver Convite")}
        </div>
        <p style="color: #6B7280; font-size: 14px;">Se você não conhece este evento, pode ignorar este e-mail com segurança.</p>
        `,
    }),
  }),

  presentationFinished: ({
    name,
    presentationName,
    projectCount,
    evaluationCount,
    resultsUrl,
  }: MailPresentationFinishedParams) => ({
    subject: `A apresentação "${presentationName}" foi encerrada - Santa Avalia`,
    html: getEmailBaseHTML({
      title: "Apresentação encerrada",
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>A apresentação <strong>${escapeHtml(presentationName)}</strong> foi encerrada e as notas finais já estão calculadas.</p>
        <table cellpadding="0" cellspacing="0" border="0" style="margin: 20px 0; width: 100%;">
          <tr>
            <td style="background-color: ${SOFT_RED_BG}; border-radius: 12px; padding: 16px 20px; width: 50%;">
              <div style="font-size: 24px; font-weight: 700; color: ${DARK_COLOR};">${projectCount}</div>
              <div style="font-size: 13px; color: ${MUTED_COLOR};">${projectCount === 1 ? "projeto apresentado" : "projetos apresentados"}</div>
            </td>
            <td style="width: 12px;"></td>
            <td style="background-color: ${SOFT_RED_BG}; border-radius: 12px; padding: 16px 20px; width: 50%;">
              <div style="font-size: 24px; font-weight: 700; color: ${DARK_COLOR};">${evaluationCount}</div>
              <div style="font-size: 13px; color: ${MUTED_COLOR};">${evaluationCount === 1 ? "avaliação concluída" : "avaliações concluídas"}</div>
            </td>
          </tr>
        </table>
        <p>Confira o ranking e o resultado de cada projeto:</p>
        <div style="margin: 28px 0;">
            ${getCTAButton(resultsUrl, "Ver resultados")}
        </div>
        `,
    }),
  }),

  externalEvaluatorInvite: ({
    name,
    contextName,
    invitedByName,
    evaluateUrl,
  }: MailExternalEvaluatorInviteParams) => ({
    subject: `Convite para avaliar projetos em "${contextName}" - Santa Avalia`,
    html: getEmailBaseHTML({
      title: "Convite para Avaliar",
      footerReason: EXTERNAL_FOOTER_REASON,
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p><strong>${escapeHtml(invitedByName)}</strong> convidou você para avaliar projetos de <strong>${escapeHtml(contextName)}</strong> na plataforma Santa Avalia.</p>
        <p>Não é preciso criar conta: o botão abaixo abre a lista de projetos que você pode avaliar.</p>
        <div style="margin: 28px 0;">
            ${getCTAButton(evaluateUrl, "Avaliar projetos")}
        </div>
        <p style="color: #6B7280; font-size: 14px;">Este link é pessoal — não o compartilhe. Se você não esperava este convite, pode ignorar este e-mail.</p>
        `,
    }),
  }),

  externalEvaluationCopy: ({
    name,
    contextName,
    projectName,
    formTitle,
    submittedAt,
    finalGrade,
    items,
    generalFeedback,
  }: MailExternalEvaluationCopyParams) => ({
    subject: `Cópia da sua avaliação de "${projectName}" - Santa Avalia`,
    html: getEmailBaseHTML({
      title: "Avaliação Recebida",
      footerReason: EXTERNAL_FOOTER_REASON,
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Recebemos sua avaliação do projeto <strong>${escapeHtml(projectName)}</strong> (${escapeHtml(formTitle)}) em <strong>${escapeHtml(contextName)}</strong>, enviada em ${escapeHtml(submittedAt)}.</p>
        ${finalGrade !== null ? `<p>Nota da sua avaliação: <strong>${escapeHtml(finalGrade)}</strong></p>` : ""}
        <table width="100%" cellpadding="6" cellspacing="0" border="0" style="border-collapse: collapse; margin: 16px 0; font-size: 0.95em;">
          ${items
            .map(
              (item) => `<tr><td style="border-bottom: 1px solid #eee; color: #555; width: 45%; vertical-align: top;">${escapeHtml(item.question)}</td><td style="border-bottom: 1px solid #eee; vertical-align: top;">${escapeHtml(item.answer)}</td></tr>`,
            )
            .join("")}
        </table>
        ${generalFeedback ? `<p><strong>Comentário geral:</strong><br/>${escapeHtml(generalFeedback)}</p>` : ""}
        <p style="color: #6B7280; font-size: 14px;">Guarde este e-mail como comprovante. Se não foi você quem enviou, avise a organização do evento.</p>
        `,
    }),
  }),

  externalEvaluationReopened: ({ name, contextName, projectName, formTitle, reason }: MailExternalEvaluationReopenedParams) => ({
    subject: `Sua avaliação de "${projectName}" foi reaberta - Santa Avalia`,
    html: getEmailBaseHTML({
      title: "Avaliação Reaberta",
      footerReason: EXTERNAL_FOOTER_REASON,
      mailContent: `
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>A organização de <strong>${escapeHtml(contextName)}</strong> reabriu sua avaliação do projeto <strong>${escapeHtml(projectName)}</strong> (${escapeHtml(formTitle)}). Suas respostas foram mantidas.</p>
        ${reason ? `<p><strong>Motivo:</strong> ${escapeHtml(reason)}</p>` : ""}
        <p>Para revisar e enviar de novo, use o mesmo link do convite que você recebeu por e-mail.</p>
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
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(organizerName))}!</h2>
        <p><strong>${escapeHtml(requesterName)}</strong> solicitou participar do evento <strong>${escapeHtml(eventName)}</strong>.</p>
        <p>Acesse a plataforma para aprovar ou recusar a solicitação:</p>
        <div style="margin: 28px 0;">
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
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Recebemos uma solicitação para reativar sua conta na plataforma <strong>Santa Avalia</strong>.</p>
        <p>Para confirmar sua intenção, clique no botão abaixo. O link é válido por <strong>24 horas</strong>.</p>
        <div style="margin: 28px 0;">
            ${getCTAButton(reactivationLink, "Confirmar Reativação")}
        </div>
        <p style="color: #6B7280; font-size: 14px;">Se você não solicitou a reativação desta conta, ignore este e-mail com segurança.</p>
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
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Sua solicitação de reativação de conta foi recebida e está aguardando análise de um administrador.</p>
        <p>Assim que sua solicitação for processada, você receberá um novo e-mail informando o resultado.</p>
        <p style="color: #6B7280; font-size: 14px;">Caso tenha alguma dúvida, entre em contato com a equipe responsável.</p>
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
        <h2 style="color: ${DARK_COLOR}; font-size: 20px; font-weight: 600; margin: 8px 0 8px;">Olá, ${escapeHtml(getFirstName(name))}!</h2>
        <p>Informamos que sua solicitação <strong>"${escapeHtml(requestTitle)}"</strong> foi analisada e não pôde ser aprovada.</p>
        <p><strong>Motivo informado pelo administrador:</strong></p>
        <blockquote style="border-left: 4px solid #e0e0e0; margin: 10px 0; padding: 10px 16px; color: #555; font-style: italic;">
          ${escapeHtml(rejectionReason)}
        </blockquote>
        <p style="color: #6B7280; font-size: 14px;">Caso acredite que houve um engano ou queira mais informações, entre em contato com a equipe responsável.</p>
        `,
    }),
  }),

  /** Ajuda → Contato: vai para a caixa do suporte; "Responder" cai em quem escreveu (replyTo). */
  supportContact: ({
    name,
    email,
    category,
    subject,
    message,
  }: { name: string; email: string; category: string; subject: string; message: string }) => ({
    subject: `[Contato] ${category}: ${subject}`,
    html: getEmailBaseHTML({
      title: "Nova mensagem de contato",
      footerReason: "Mensagem enviada pelo formulário de contato da Central de ajuda.",
      mailContent: `
        <p><strong>De:</strong> ${escapeHtml(name)} (${escapeHtml(email)})</p>
        <p><strong>Categoria:</strong> ${escapeHtml(category)}</p>
        <p><strong>Assunto:</strong> ${escapeHtml(subject)}</p>
        <blockquote style="border-left: 4px solid #e0e0e0; margin: 10px 0; padding: 10px 16px; color: #555;">
          ${escapeHtml(message).replace(/\r?\n/g, "<br/>")}
        </blockquote>
        `,
    }),
  }),
};
