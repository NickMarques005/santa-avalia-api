import { z } from "zod";
import { isValidDeadline } from "../helpers/eventDeadline.helper";
import { ReportColorSchema, ReportLogoImageIdSchema } from "../../reports/dtos/reportAppearanceFields";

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
    notifyRoles: z.array(z.string()).optional(), // ideal: restringir ao enum de EventRole se disponível
    reminders: z
      .object({
        beforeStart: z.boolean().optional(),
        endingSoon: z.boolean().optional(),
        pendingEvaluations: z.boolean().optional(),
      })
      .optional(),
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

/* Prazo em data (YYYY-MM-DD, o que o seletor envia) ou data e hora ISO — texto qualquer não passa. */
const DeadlineSchema = z.string().refine(isValidDeadline, "Data inválida.").nullable().optional();

/* Registration */
export const EventRegistrationSettingsSchema = z
  .object({
    enabled: z.boolean(),
    requireApproval: z.boolean().optional(),
    maxParticipants: z.number().int().min(1).nullable().optional(),
    registrationDeadline: DeadlineSchema,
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
    // null = desligar (o PATCH faz merge: omitir a chave não limparia o valor salvo).
    outlierThresholdPoints: z.number().positive().nullable().optional(),
    resultsVisibleToEvaluators: z.boolean().optional(),
  })
  .optional();

/* Submissions */
export const EventSubmissionSettingsSchema = z
  .object({
    deadline: DeadlineSchema,
    allowEditsAfterDeadline: z.boolean().optional(),
  })
  .optional();

/* Form builder */
export const EventFormBuilderSettingsSchema = z
  .object({
    autoVersioningEnabled: z.boolean().nullable().optional(),
    defaultQuestionsRequired: z.boolean().nullable().optional(),
    defaultScoringMode: z.enum(["none", "enabled"]).nullable().optional(),
    defaultMaxScore: z.number().min(1).max(1000).nullable().optional(),
    defaultSubmissionMode: z.enum(["single", "singleWithRevision", "multiple"]).nullable().optional(),
    defaultConfirmationMessage: z.string().max(500).nullable().optional(),
    requireJustificationBelowAverage: z.boolean().nullable().optional(),
    defaultAverageScore: z.number().min(0).max(1000).nullable().optional(),
    showWeightsToEvaluator: z.boolean().nullable().optional(),
    allowGeneralComment: z.boolean().nullable().optional(),
  })
  .optional();

/* Feedback */
export const EventFeedbackSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    allowPublicComments: z.boolean().optional(),
    anonymousFeedback: z.boolean().optional(),
  })
  .optional();

/* Collaboration */
export const EventCollaborationSettingsSchema = z
  .object({
    presence: z
      .object({
        live: z.boolean().optional(),
        edit: z.boolean().optional(),
        formBuilder: z.boolean().optional(),
      })
      .optional(),
  })
  .optional();

/* Relatórios — RDN Relatórios §5.1/§7. Tema mínimo (sem ReportTheme próprio)
   + restrição de geração self-service por avaliador. */
export const EventReportsSettingsSchema = z
  .object({
    allowEvaluatorSelfReports: z.boolean().optional(),
    appearance: z
      .object({
        // null/"" = voltar ao padrão (o PATCH faz merge: omitir a chave não limparia o valor salvo).
        primaryColor: ReportColorSchema.nullable().optional(),
        logoImageId: ReportLogoImageIdSchema.nullable().optional(),
        showLogo: z.boolean().nullable().optional(),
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