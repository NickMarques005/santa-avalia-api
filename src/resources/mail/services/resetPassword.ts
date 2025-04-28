import { mailTemplates } from "../../../utils/mail/mail_templates/mailTemplates";
import { sendEmail } from "../../../utils/mail/sendMail";

interface ResetPasswordMailServiceParams {
    name: string;
    email: string;
    resetLink: string;
}

export const resetPasswordMailService = async ({ name, email, resetLink }: ResetPasswordMailServiceParams) => {
    const { subject, html } = mailTemplates.resetPassword({ name, resetLink });
    await sendEmail({ to: email, subject, html });
};