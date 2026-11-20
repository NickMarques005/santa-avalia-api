import { UserRoleType } from "../user/role.types";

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

export interface MailAccountDeactivatedParams {
    name: string;
}

export interface MailAccountRestoredParams {
    name: string;
}

export interface MailExternalEvaluatorInviteParams {
    name: string;
    contextName: string;
    invitedByName: string;
    evaluateUrl: string;
}

export interface MailExternalEvaluationCopyParams {
    name: string;
    contextName: string;
    projectName: string;
    formTitle: string;
    submittedAt: string;
    /** Já formatada na escala do form; `null` = sem nota. */
    finalGrade: string | null;
    items: { question: string; answer: string }[];
    generalFeedback: string | null;
}

export interface MailExternalEvaluationReopenedParams {
    name: string;
    contextName: string;
    projectName: string;
    formTitle: string;
    reason: string | null;
}

export interface MailEventInviteParams {
    name: string;
    eventName: string;
    invitedByName: string;
    respondUrl: string;
}

export interface MailPresentationFinishedParams {
    name: string;
    presentationName: string;
    projectCount: number;
    evaluationCount: number;
    resultsUrl: string;
}

export interface MailEventJoinRequestParams {
    organizerName: string;
    organizerEmail: string;
    requesterName: string;
    eventName: string;
    respondUrl: string;
}

export interface MailAccountReactivationLinkParams {
    name: string;
    reactivationLink: string;
}

export interface MailAccountReactivationRequestParams {
    name: string;
}

export interface MailRequestRejectedParams {
    name: string;
    requestTitle: string;
    rejectionReason: string;
}