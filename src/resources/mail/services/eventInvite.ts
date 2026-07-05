import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface EventInviteMailServiceParams {
  name: string;
  email: string;
  eventName: string;
  invitedByName: string;
  respondUrl: string;
}

export const eventInviteMailService = async ({
  name,
  email,
  eventName,
  invitedByName,
  respondUrl,
}: EventInviteMailServiceParams) => {
  const { subject, html } = mailTemplates.eventInvite({ name, eventName, invitedByName, respondUrl });
  await sendEmail({ to: email, subject, html });
};
