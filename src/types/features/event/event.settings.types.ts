import { EventRolePermissionsMap } from "./event.permissions.types";
import { EventRole, EventVisibility } from "./event.structure.types";

/** chat / comunicação */
export interface EventChatSettings {
  enabled: boolean;
  retentionDays?: number | null;
  moderationEnabled?: boolean; // ativar moderação no chat
}

/** notificações */
export interface EventNotificationSettings {
  emailOnRegistration?: boolean;
  emailOnProjectSubmission?: boolean;
  notifyRoles?: EventRole[]; // quais papéis recebem notificações
  pushEnabled?: boolean; // notificações push (web/app)
  digestFrequency?: "immediate" | "daily" | "weekly" // Gerenciar frequência de notificações
}

/** inscrição / registro */
export interface EventRegistrationSettings {
  enabled: boolean;
  requireApproval?: boolean; // se true, gerente aprova inscrições
  maxParticipants?: number | null;
  registrationDeadline?: string | null; // ISO date
}

/** avaliação / assessment */
export interface EventEvaluationSettings {
  anonymous?: boolean; // avaliações anônimas
  multipleRounds?: number; // número de rodadas de avaliação
  feedbackVisibleToPublic?: boolean; // se usuários veem feedback
}

/** submissões / projetos */
export interface EventSubmissionSettings {
  allowEditsAfterDeadline?: boolean;
}

/** formulários personalizados */
export interface EventFormBuilderSettings {
  requiredFields?: string[]; // ex: ["grade", "comment"]
  allowEditsAfterSubmit?: boolean;
  maxCollaboratorsPerBuild?: number;
}

/** feedback & transparência */
export interface EventFeedbackSettings {
  enabled?: boolean;
  resultsVisibleToAllEvaluators?: boolean;
  allowPublicComments?: boolean;
  anonymousFeedback?: boolean;
}

/** colaboração em tempo real */
export interface EventCollaborationSettings {
  presenceEnabled?: boolean; // exibir quem está online
  showCursors?: boolean; // mostrar cursores de outros usuários
}

/** configurações gerais do evento agrupadas */
export interface EventSettings {
  visibility?: EventVisibility;
  roles?: EventRolePermissionsMap;
  chat?: EventChatSettings;
  registration?: EventRegistrationSettings;
  notifications?: EventNotificationSettings;
  evaluation?: EventEvaluationSettings;
  submissions?: EventSubmissionSettings;
  formBuilder?: EventFormBuilderSettings;
  feedback?: EventFeedbackSettings;
  collaboration?: EventCollaborationSettings;
}