import { mailTemplates } from "../../../utils/mail/mail_templates/mailTemplates";
import { sendEmail } from "../../../utils/mail/sendMail";

interface PasswordUpdatedMailServiceParams {
    name: string;
    email: string;
}

export const passwordUpdatedMailService = async ({ name, email }: PasswordUpdatedMailServiceParams) => {
    const { subject, html } = mailTemplates.passwordUpdated({ name });
    await sendEmail({ to: email, subject, html });
};