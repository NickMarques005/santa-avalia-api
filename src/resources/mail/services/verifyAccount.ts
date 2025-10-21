import { UserRoleType } from '../../../types/user/role.types';
import { sendEmail } from '../base/sendMail';
import { mailTemplates } from '../mailTemplates/mailTemplates';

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