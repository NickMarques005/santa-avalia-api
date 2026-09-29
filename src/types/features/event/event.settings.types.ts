import { EventRolePermissionsMap, EventPermissionPreset } from "./event.permissions.types";
import { EventRole, EventVisibility } from "./event.structure.types";

/** notificações */
export interface EventNotificationSettings {
  emailOnMemberJoined?: boolean;
  // Quando um projeto é finalizado (todas as avaliações concluídas) — depende
  // do domínio Evaluation, que ainda não computa esse estado de verdade.
  emailOnProjectFinalized?: boolean;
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
  // Organizadores podem adicionar membros direto (POST /:id/members), sem
  // convite/aceite. Distinto de requireApproval — esse campo é sobre a
  // AÇÃO DO ORGANIZADOR de adicionar outra pessoa, requireApproval é sobre
  // o AUTOSSERVIÇO de quem pede pra entrar (entry_request).
  allowDirectAdd?: boolean;
}

/** avaliação / assessment */
export interface EventEvaluationSettings {
  anonymous?: boolean; // avaliações anônimas
  // Teto de rounds permitidos por FormAssignment — undefined = ilimitado
  // (RDN Tarefa 4, seção 6.1). Validado em POST .../rounds.
  multipleRounds?: number;
  feedbackVisibleToPublic?: boolean; // se usuários veem feedback
  // RDN Sessões do Evento §7 — default "free". Só editável em draft.
  sessionMode?: "assigned" | "free";
  // Método de consolidação entre avaliadores (Tarefa 4, Fase B) — nome
  // deliberadamente distinto de Form.settings.reports.aggregationMethod
  // (agregação dentro de 1 formulário, conceito diferente).
  consolidationMethod?: "simpleMean" | "weightedMean";
  // Threshold de outlier em pontos de nota absolutos (não desvio-padrão).
  outlierThresholdPoints?: number;
}

// Prazo de avaliação dos projetos do evento e o que acontece depois dele —
// não existe "aluno" nesse app pra "submeter" nada; é sempre staff
// (organizador/gerente/avaliador) editando dados do projeto.
export interface EventSubmissionSettings {
  // Prazo (ISO date) até quando o projeto precisa estar pronto pra avaliação.
  // Referenciado por allowEditsAfterDeadline — sem trava real ainda (depende
  // do domínio Evaluation, que não existe de verdade hoje).
  deadline?: string | null;
  // Se true, membros com canManageResources podem editar dados do PROJETO
  // (nome, descrição, grupo, disciplinas — não a avaliação em si) mesmo
  // depois de `deadline`, pra viabilizar que o projeto seja avaliado.
  allowEditsAfterDeadline?: boolean;
}

/** formulários personalizados */
export interface EventFormBuilderSettings {
  requiredFields?: string[]; // ex: ["grade", "comment"]
  // Se true, avaliadores podem reabrir e editar a PRÓPRIA AVALIAÇÃO
  // (nota/comentário) já enviada — diferente de
  // EventSubmissionSettings.allowEditsAfterDeadline, que é sobre editar os
  // dados do projeto em si, não a avaliação.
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

/** relatórios — RDN Relatórios §5.1/§7 (tema mínimo, sem ReportTheme próprio) */
export interface EventReportsSettings {
  // avaliador sem canGenerateReports ainda pode gerar relatório "evaluation"
  // da própria avaliação, sempre efêmero (RDN §5.1).
  allowEvaluatorSelfReports?: boolean;
  appearance?: {
    primaryColor?: string;
    logoUrl?: string;
  };
}

/** o que é exibido na página pública do evento */
export interface EventDisplaySettings {
  showProjects?: boolean;
  showDisciplines?: boolean;
  showMembers?: boolean;
}

/** configurações gerais do evento agrupadas */
export interface EventSettings {
  visibility?: EventVisibility;
  // Quando != "custom", `roles` é sempre derivado deste preset no servidor —
  // ver eventSettings.service.ts. Ausente em eventos criados antes desta
  // feature: tratado como "custom" (comportamento anterior preservado).
  permissionPreset?: EventPermissionPreset;
  roles?: EventRolePermissionsMap;
  display?: EventDisplaySettings;
  registration?: EventRegistrationSettings;
  notifications?: EventNotificationSettings;
  evaluation?: EventEvaluationSettings;
  submissions?: EventSubmissionSettings;
  formBuilder?: EventFormBuilderSettings;
  feedback?: EventFeedbackSettings;
  collaboration?: EventCollaborationSettings;
  reports?: EventReportsSettings;
}