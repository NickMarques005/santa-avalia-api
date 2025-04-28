import { mailTemplates } from "../../../utils/mail/mail_templates/mailTemplates";
import { sendEmail } from "../../../utils/mail/sendMail";

interface WelcomeUserMailServiceParams {
    name: string;
    email: string;
}

export const welcomeUserMailService = async ({ name, email }: WelcomeUserMailServiceParams) => {
    const { subject, html } = mailTemplates.welcomeUser({ name });
    await sendEmail({ to: email, subject, html });
};