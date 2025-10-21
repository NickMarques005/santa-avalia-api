
import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface ResetPasswordMailServiceParams {
    name: string;
    email: string;
    resetLink: string;
}

export const resetPasswordMailService = async ({ name, email, resetLink }: ResetPasswordMailServiceParams) => {
    const { subject, html } = mailTemplates.resetPassword({ name, resetLink });
    await sendEmail({ to: email, subject, html });
};