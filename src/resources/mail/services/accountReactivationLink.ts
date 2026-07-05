import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface AccountReactivationLinkMailServiceParams {
    name: string;
    email: string;
    reactivationLink: string;
}

export const accountReactivationLinkMailService = async ({
    name,
    email,
    reactivationLink,
}: AccountReactivationLinkMailServiceParams) => {
    const { subject, html } = mailTemplates.accountReactivationLink({ name, reactivationLink });
    await sendEmail({ to: email, subject, html });
};
