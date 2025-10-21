import { z } from "zod";

/**
 * Permissões por cargo
 * - canEditEvent / canManageMembers são obrigatórias (booleans). Os demais são opcionais booleans.
 */
export const RolePermissionsSchema = z
  .object({
    canEditEvent: z.boolean(),
    canManageMembers: z.boolean(),
    canPublish: z.boolean().optional(),
    canManageSettings: z.boolean().optional(),
    canGrade: z.boolean().optional(),
    canSubmitProject: z.boolean().optional(),
    canModerateChat: z.boolean().optional(),
    canInviteGuests: z.boolean().optional(),
    canViewAnalytics: z.boolean().optional(),
  })
  .catchall(z.boolean().optional()); // permite customPermission: boolean

// Aqui usamos keyType + valueType para compatibilidade com algumas versões do zod.
export const EventRolePermissionsMapSchema = z.record(z.string(), RolePermissionsSchema).optional();

/* Chat settings */
export const EventChatSettingsSchema = z
  .object({
    enabled: z.boolean(),
    retentionDays: z.number().nullable().optional(),
    moderationEnabled: z.boolean().optional(),
  })
  .optional();

/* Notifications */
export const EventNotificationSettingsSchema = z
  .object({
    emailOnRegistration: z.boolean().optional(),
    emailOnProjectSubmission: z.boolean().optional(),
    notifyRoles: z.array(z.string()).optional(), // ideal: restringir ao enum de EventRole se disponível
    pushEnabled: z.boolean().optional(),
    digestFrequency: z.union([z.literal("immediate"), z.literal("daily"), z.literal("weekly")]).optional(),
  })
  .optional();

/* Analytics */
export const EventAnalyticSettingsSchema = z.object({ enabled: z.boolean().optional() }).optional();

/* Registration */
export const EventRegistrationSettingsSchema = z
  .object({
    enabled: z.boolean(),
    requireApproval: z.boolean().optional(),
    maxParticipants: z.number().nullable().optional(),
    registrationDeadline: z.string().nullable().optional(),
  })
  .optional();

/* Evaluation */
export const EventEvaluationSettingsSchema = z
  .object({
    anonymous: z.boolean().optional(),
    multipleRounds: z.number().int().positive().optional(),
    feedbackVisibleToPublic: z.boolean().optional(),
  })
  .optional();

/* Submissions */
export const EventSubmissionSettingsSchema = z
  .object({
    allowEditsAfterDeadline: z.boolean().optional(),
  })
  .optional();

/* Form builder */
export const EventFormBuilderSettingsSchema = z
  .object({
    requiredFields: z.array(z.string()).optional(),
    allowEditsAfterSubmit: z.boolean().optional(),
    maxCollaboratorsPerBuild: z.number().int().positive().optional(),
  })
  .optional();

/* Feedback */
export const EventFeedbackSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    resultsVisibleToAllEvaluators: z.boolean().optional(),
    allowPublicComments: z.boolean().optional(),
    anonymousFeedback: z.boolean().optional(),
  })
  .optional();

/* Collaboration */
export const EventCollaborationSettingsSchema = z
  .object({
    presenceEnabled: z.boolean().optional(),
    showCursors: z.boolean().optional(),
  })
  .optional();

/* Security */
export const EventSecuritySettingsSchema = z
  .object({
    auditLogEnabled: z.boolean().optional(),
    dataExportEnabled: z.boolean().optional(),
  })
  .optional();

/* Top-level EventSettings schema */
export const EventSettingsSchema = z.object({
  visibility: z.string().optional(), // ideal: z.enum([...]) se EventVisibility estiver disponível/compartilhado
  roles: EventRolePermissionsMapSchema,
  chat: EventChatSettingsSchema,
  registration: EventRegistrationSettingsSchema,
  notifications: EventNotificationSettingsSchema,
  analytics: EventAnalyticSettingsSchema,
  evaluation: EventEvaluationSettingsSchema,
  submissions: EventSubmissionSettingsSchema,
  formBuilder: EventFormBuilderSettingsSchema,
  feedback: EventFeedbackSettingsSchema,
  collaboration: EventCollaborationSettingsSchema,
  security: EventSecuritySettingsSchema,
});

export type EventSettingsValidation = z.infer<typeof EventSettingsSchema>;
export type EventRolePermissionsValidation = z.infer<typeof RolePermissionsSchema>;
export type EventRolePermissionValidationMap = z.infer<typeof EventRolePermissionsMapSchema>;