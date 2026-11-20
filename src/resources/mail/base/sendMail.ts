import * as Brevo from "@getbrevo/brevo";

interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  /** "Responder" vai para este endereço (ex.: contato do suporte responde direto a quem escreveu). */
  replyTo?: string;
}

export const sendEmail = async ({ to, subject, html, replyTo }: SendEmailParams) => {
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
