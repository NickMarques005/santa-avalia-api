
import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface PasswordUpdatedMailServiceParams {
    name: string;
    email: string;
}

export const passwordUpdatedMailService = async ({ name, email }: PasswordUpdatedMailServiceParams) => {
    const { subject, html } = mailTemplates.passwordUpdated({ name });
    await sendEmail({ to: email, subject, html });
};