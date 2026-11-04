import { z } from "zod";
import {
  EventRolePermissionsMapSchema,
  PermissionPresetSchema,
  EventDisplaySettingsSchema,
  EventRegistrationSettingsSchema,
  EventNotificationSettingsSchema,
  EventEvaluationSettingsSchema,
  EventSubmissionSettingsSchema,
  EventFormBuilderSettingsSchema,
  EventFeedbackSettingsSchema,
  EventCollaborationSettingsSchema,
  EventReportsSettingsSchema,
} from "../validations/event.settings.schema";

// Validação da estrutura das configurações do evento
export const UpdateEventSettingsDto = z.object({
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

export type UpdateEventSettingsInput = z.infer<typeof UpdateEventSettingsDto>;
