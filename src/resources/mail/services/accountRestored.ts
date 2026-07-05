import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface AccountRestoredMailServiceParams {
    name: string;
    email: string;
}

export const accountRestoredMailService = async ({ name, email }: AccountRestoredMailServiceParams) => {
    const { subject, html } = mailTemplates.accountRestored({ name });
    await sendEmail({ to: email, subject, html });
};
