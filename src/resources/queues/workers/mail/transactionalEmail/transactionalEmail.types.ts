export interface AccountVerificationEmailPayload {
  name: string;
  email: string;
  role: string;
  verifyLink: string;
}

export interface WelcomeUserEmailPayload {
  name: string;
  email: string;
}

export interface ResetPasswordEmailPayload {
  name: string;
  email: string;
  resetLink: string;
}

export interface AccountDeactivatedEmailPayload {
  name: string;
  email: string;
}

export interface AccountRestoredEmailPayload {
  name: string;
  email: string;
}

export interface PasswordUpdatedEmailPayload {
  name: string;
  email: string;
}

export interface AccountReactivationLinkEmailPayload {
  name: string;
  email: string;
  reactivationLink: string;
}

export interface AccountReactivationRequestEmailPayload {
  name: string;
  email: string;
}

export interface ExternalEvaluatorInviteEmailPayload {
  name: string;
  email: string;
  contextName: string;
  invitedByName: string;
  evaluateUrl: string;
}

/** E-mail já renderizado no enqueue (templates sem processor próprio, ex.: avisos ao avaliador externo). */
export interface PrebuiltEmailPayload {
  email: string;
  subject: string;
  html: string;
  replyTo?: string;
}

export interface EventInviteEmailPayload {
  name: string;
  email: string;
  eventName: string;
  invitedByName: string;
  respondUrl: string;
}

export interface EventJoinRequestEmailPayload {
  organizerName: string;
  organizerEmail: string;
  requesterName: string;
  eventName: string;
  respondUrl: string;
}

export interface RequestRejectedEmailPayload {
  name: string;
  email: string;
  requestTitle: string;
  rejectionReason: string;
}

export type TransactionalEmailJobData =
  | { type: "account-verification"; payload: AccountVerificationEmailPayload }
  | { type: "welcome-user"; payload: WelcomeUserEmailPayload }
  | { type: "reset-password"; payload: ResetPasswordEmailPayload }
  | { type: "account-deactivated"; payload: AccountDeactivatedEmailPayload }
  | { type: "account-restored"; payload: AccountRestoredEmailPayload }
  | { type: "password-updated"; payload: PasswordUpdatedEmailPayload }
  | { type: "account-reactivation-link"; payload: AccountReactivationLinkEmailPayload }
  | { type: "account-reactivation-request"; payload: AccountReactivationRequestEmailPayload }
  | { type: "event-invite"; payload: EventInviteEmailPayload }
  | { type: "external-evaluator-invite"; payload: ExternalEvaluatorInviteEmailPayload }
  | { type: "prebuilt"; payload: PrebuiltEmailPayload }
  | { type: "event-join-request"; payload: EventJoinRequestEmailPayload }
  | { type: "request-rejected"; payload: RequestRejectedEmailPayload };

export type TransactionalEmailType = TransactionalEmailJobData["type"];
