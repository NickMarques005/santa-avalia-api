import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface EventJoinRequestMailServiceParams {
  organizerName: string;
  organizerEmail: string;
  requesterName: string;
  eventName: string;
  respondUrl: string;
}

export const eventJoinRequestMailService = async ({
  organizerName,
  organizerEmail,
  requesterName,
  eventName,
  respondUrl,
}: EventJoinRequestMailServiceParams) => {
  const { subject, html } = mailTemplates.eventJoinRequest({
    organizerName,
    organizerEmail,
    requesterName,
    eventName,
    respondUrl,
  });
  await sendEmail({ to: organizerEmail, subject, html });
};
