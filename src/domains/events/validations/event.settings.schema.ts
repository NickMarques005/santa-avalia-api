import { z } from "zod";

/**
 * Permissões por cargo
 * - canEditEvent / canManageMembers são obrigatórias (booleans). Os demais são opcionais booleans.
 */
export const RolePermissionsSchema = z.object({
  canEditEvent: z.boolean(),
  canManageMembers: z.boolean(),
  canPublish: z.boolean().optional(),
  canManageSettings: z.boolean().optional(),
  canGrade: z.boolean().optional(),
  canManageResources: z.boolean().optional(),
  canManageSessions: z.boolean().optional(),
  canInviteGuests: z.boolean().optional(),
  canViewActivities: z.boolean().optional(),
  canExportData: z.boolean().optional(),
  canManageEvaluations: z.boolean().optional(),
  canGenerateReports: z.boolean().optional(),
});

// Aqui usamos keyType + valueType para compatibilidade com algumas versões do zod.
export const EventRolePermissionsMapSchema = z.record(z.string(), RolePermissionsSchema).optional();

/* Notifications */
export const EventNotificationSettingsSchema = z
  .object({
    emailOnMemberJoined: z.boolean().optional(),
    emailOnProjectFinalized: z.boolean().optional(),
    notifyRoles: z.array(z.string()).optional(), // ideal: restringir ao enum de EventRole se disponível
    pushEnabled: z.boolean().optional(),
    digestFrequency: z.union([z.literal("immediate"), z.literal("daily"), z.literal("weekly")]).optional(),
  })
  .optional();

/* Display — o que é exibido na página pública do evento */
export const EventDisplaySettingsSchema = z
  .object({
    showProjects: z.boolean().optional(),
    showDisciplines: z.boolean().optional(),
    showMembers: z.boolean().optional(),
  })
  .optional();

/* Registration */
export const EventRegistrationSettingsSchema = z
  .object({
    enabled: z.boolean(),
    requireApproval: z.boolean().optional(),
    maxParticipants: z.number().nullable().optional(),
    registrationDeadline: z.string().nullable().optional(),
    allowDirectAdd: z.boolean().optional(),
  })
  .optional();

/* Evaluation */
export const EventEvaluationSettingsSchema = z
  .object({
    anonymous: z.boolean().optional(),
    // Teto de rounds permitidos por FormAssignment (RDN Tarefa 4, seção 6.1)
    // — undefined = ilimitado. Validado em POST .../rounds.
    multipleRounds: z.number().int().positive().optional(),
    feedbackVisibleToPublic: z.boolean().optional(),
    // RDN Sessões do Evento §7 — default "free". Só editável em draft (ver
    // gate em eventSettings.service.ts).
    sessionMode: z.enum(["assigned", "free"]).optional(),
    // Método de consolidação entre avaliadores (Tarefa 4, Fase B) — distinto
    // de Form.settings.reports.aggregationMethod (agregação dentro do form).
    consolidationMethod: z.enum(["simpleMean", "weightedMean"]).optional(),
    // Threshold de outlier em pontos de nota absolutos, não desvio-padrão.
    outlierThresholdPoints: z.number().positive().optional(),
  })
  .optional();

/* Submissions */
export const EventSubmissionSettingsSchema = z
  .object({
    deadline: z.string().nullable().optional(),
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

/* Relatórios — RDN Relatórios §5.1/§7. Tema mínimo (sem ReportTheme próprio)
   + restrição de geração self-service por avaliador. */
export const EventReportsSettingsSchema = z
  .object({
    allowEvaluatorSelfReports: z.boolean().optional(),
    appearance: z
      .object({
        primaryColor: z.string().optional(),
        logoUrl: z.string().optional(),
      })
      .optional(),
  })
  .optional();

// Expandido em EventRolePermissionsMap por normalizeEventSettings.ts na
// criação (helpers/defaultEventPermissions.ts) e persistido em
// EventSettings.permissionPreset. Quando != "custom", eventSettings.service.ts
// deriva `roles` a partir dele no servidor e rejeita tentativa de mandar
// `roles` sem antes trocar o preset pra "custom" (ver updateEventSettings).
export const PermissionPresetSchema = z.enum(["default", "open", "strict", "custom"]).optional();

/* Top-level EventSettings schema */
export const EventSettingsSchema = z.object({
  visibility: z.enum(["public", "internal", "unlisted", "private"]).optional(),
  permissionPreset: PermissionPresetSchema,
  roles: EventRolePermissionsMapSchema,
  display: EventDisplaySettingsSchema,
  registration: EventRegistrationSettingsSchema,
  notifications: EventNotificationSettingsSchema,
  evaluation: EventEvaluationSettingsSchema,
  submissions: EventSubmissionSettingsSchema,
  formBuilder: EventFormBuilderSettingsSchema,
  feedback: EventFeedbackSettingsSchema,
  collaboration: EventCollaborationSettingsSchema,
  reports: EventReportsSettingsSchema,
});

export type EventSettingsValidation = z.infer<typeof EventSettingsSchema>;
export type EventRolePermissionsValidation = z.infer<typeof RolePermissionsSchema>;
export type EventRolePermissionValidationMap = z.infer<typeof EventRolePermissionsMapSchema>;