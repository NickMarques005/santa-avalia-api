import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface AccountReactivationRequestMailServiceParams {
    name: string;
    email: string;
}

export const accountReactivationRequestMailService = async ({
    name,
    email,
}: AccountReactivationRequestMailServiceParams) => {
    const { subject, html } = mailTemplates.accountReactivationRequest({ name });
    await sendEmail({ to: email, subject, html });
};
