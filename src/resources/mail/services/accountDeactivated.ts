import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface AccountDeactivatedMailServiceParams {
    name: string;
    email: string;
}

export const accountDeactivatedMailService = async ({ name, email }: AccountDeactivatedMailServiceParams) => {
    const { subject, html } = mailTemplates.accountDeactivated({ name });
    await sendEmail({ to: email, subject, html });
};
