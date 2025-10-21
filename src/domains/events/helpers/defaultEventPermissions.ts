import { EVENT_ROLE_PERMISSIONS, EventRolePermissions } from "@app-types/features/event/event.permissions.types";

/**
 * Default de permissões do evento por cargo
 */
export const DefaultEventRolePermissions: Record<string, Partial<EventRolePermissions>> = {
  administrador: Object.fromEntries(EVENT_ROLE_PERMISSIONS.map((p: string) => [p, true])) as unknown as Partial<EventRolePermissions>,
  gerente: {
    canEditEvent: true,
    canManageMembers: true,
  },
  avaliador: {
    canGrade: true,
  },
};

/* Defaults para todo o settings */
export const DefaultEventSettings = {
  visibility: "private", // padrão seguro
  roles: DefaultEventRolePermissions,
  chat: {
    enabled: true,
    retentionDays: 30,
    moderationEnabled: false,
  },
  registration: {
    enabled: false,
    requireApproval: false,
    maxParticipants: null,
    registrationDeadline: null,
  },
  notifications: {
    emailOnRegistration: true,
    emailOnProjectSubmission: true,
    notifyRoles: ["administrador", "gerente"], // padrão sugestão
    pushEnabled: false,
    digestFrequency: "daily",
  },
  analytics: {
    enabled: false,
  },
  evaluation: {
    anonymous: false,
    multipleRounds: 1,
    feedbackVisibleToPublic: false,
  },
  submissions: {
    allowEditsAfterDeadline: false,
  },
  formBuilder: {
    requiredFields: [],
    allowEditsAfterSubmit: false,
    maxCollaboratorsPerBuild: 3,
  },
  feedback: {
    enabled: false,
    resultsVisibleToAllEvaluators: false,
    allowPublicComments: false,
    anonymousFeedback: false,
  },
  collaboration: {
    presenceEnabled: false,
    showCursors: false,
  },
  security: {
    auditLogEnabled: true,
    dataExportEnabled: false,
  },
};