import { UserRoleType } from '../../../types/user/role';
import { mailTemplates } from '../../../utils/mail/mail_templates/mailTemplates';
import { sendEmail } from '../../../utils/mail/sendMail';

interface VerifyAccountMailServiceParams {
    name: string;
    email: string;
    verifyLink: string;
    role: UserRoleType;
}

export const verifyAccountMailService = async ({ name, email, verifyLink, role }: VerifyAccountMailServiceParams) => {
    const { subject, html } = mailTemplates.verifyAccount({ name, verifyLink, role });
    await sendEmail({ to: email, subject, html });
};