import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";
import { MailExternalEvaluatorInviteParams } from "../../../types/mail/mail.types";

export const externalEvaluatorInviteMailService = async ({
  email,
  ...params
}: MailExternalEvaluatorInviteParams & { email: string }) => {
  const { subject, html } = mailTemplates.externalEvaluatorInvite(params);
  await sendEmail({ to: email, subject, html });
};
