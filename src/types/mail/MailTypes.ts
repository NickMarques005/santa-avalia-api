import { UserRoleType } from "../user/role";

export interface MailBaseParams{
    mailContent: string;
}

export interface MailResetPasswordParams {
    name: string;
    resetLink: string;
}

export interface MailVerifyAccountParams {
    name: string;
    verifyLink: string;
    role: UserRoleType;
}

export interface MailWelcomeUserParams {
    name: string;
}

export interface MailPasswordUpdatedParams {
    name: string;
}