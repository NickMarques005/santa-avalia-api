
import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface WelcomeUserMailServiceParams {
    name: string;
    email: string;
}

export const welcomeUserMailService = async ({ name, email }: WelcomeUserMailServiceParams) => {
    const { subject, html } = mailTemplates.welcomeUser({ name });
    await sendEmail({ to: email, subject, html });
};