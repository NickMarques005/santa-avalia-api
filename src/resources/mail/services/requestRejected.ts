import { sendEmail } from "../base/sendMail";
import { mailTemplates } from "../mailTemplates/mailTemplates";

interface RequestRejectedMailServiceParams {
    name: string;
    email: string;
    requestTitle: string;
    rejectionReason: string;
}

export const requestRejectedMailService = async ({
    name,
    email,
    requestTitle,
    rejectionReason,
}: RequestRejectedMailServiceParams) => {
    const { subject, html } = mailTemplates.requestRejected({ name, requestTitle, rejectionReason });
    await sendEmail({ to: email, subject, html });
};
