import * as Brevo from "@getbrevo/brevo";

interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  /** "Responder" vai para este endereço (ex.: contato do suporte responde direto a quem escreveu). */
  replyTo?: string;
}

// Fora de produção o banco é cópia da produção: só envia para os endereços liberados, o resto fica no log.
const isBlockedInDev = (to: string) => {
  if (process.env.NODE_ENV === "production") return false;
  const allowlist = (process.env.MAIL_DEV_ALLOWLIST ?? "").split(",").map((e) => e.trim().toLowerCase());
  return !allowlist.includes(to.trim().toLowerCase());
};

export const sendEmail = async ({ to, subject, html, replyTo }: SendEmailParams) => {
  if (isBlockedInDev(to)) {
    console.log(`📭 (dev) e-mail não enviado para ${to} (fora do MAIL_DEV_ALLOWLIST): ${subject}`);
    return;
  }

  const apiKey = process.env.BREVO_API_KEY!;

  const apiInstance = new Brevo.TransactionalEmailsApi();
  apiInstance.setApiKey(0, apiKey);
  const sendSmtpEmail = new Brevo.SendSmtpEmail();

  sendSmtpEmail.subject = subject;
  sendSmtpEmail.htmlContent = html;
  sendSmtpEmail.sender = {
    name: process.env.MAIL_FROM_NAME!,
    email: process.env.MAIL_FROM_SENDER_EMAIL!,
  };
  sendSmtpEmail.to = [{ email: to }];
  if (replyTo) sendSmtpEmail.replyTo = { email: replyTo };

  try {
    const data = await apiInstance.sendTransacEmail(sendSmtpEmail);
    console.log("E-mail enviado com sucesso:", data.body.messageId || data);
  } catch (error) {
    console.error("Erro ao enviar e-mail:", error);
    throw new Error("Falha no envio do e-mail.");
  }
};
