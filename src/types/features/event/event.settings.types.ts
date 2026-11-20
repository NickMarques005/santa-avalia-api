import { EventRolePermissionsMap, EventPermissionPreset } from "./event.permissions.types";
import { EventRole, EventVisibility } from "./event.structure.types";

/**
 * Avisos automáticos do evento. O CANAL (in-app/push/e-mail) é decisão de cada usuário (`notificationPreferences`);
 * aqui o evento só decide se o aviso existe e quem da organização o recebe.
 */
export interface EventNotificationSettings {
  // Cargos (da conta) de membros que, além dos organizadores, recebem os avisos de gestão
  // (início, lembrete de 1h, "falta pouco" e encerramento).
  notifyRoles?: EventRole[];
  reminders?: {
    beforeStart?: boolean; // lembretes de 24h e 1h antes do início
    endingSoon?: boolean; // "falta pouco para acabar"
    pendingEvaluations?: boolean; // cobrança diária de avaliações pendentes
  };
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
  feedbackVisibleToPublic?: boolean; // se usuários veem feedback
  // RDN Sessões do Evento §7 — default "free". Só editável em draft.
  sessionMode?: "assigned" | "free";
  // Método de consolidação entre avaliadores (Tarefa 4, Fase B) — nome
  // deliberadamente distinto de Form.settings.reports.aggregationMethod
  // (agregação dentro de 1 formulário, conceito diferente).
  consolidationMethod?: "simpleMean" | "weightedMean";
  // Threshold de outlier em pontos de nota absolutos (não desvio-padrão).
  // null/ausente = detecção de outlier desligada.
  outlierThresholdPoints?: number | null;
  // Depois que o evento termina, o avaliador vê o resultado consolidado (nota e posição) dos projetos que avaliou.
  resultsVisibleToEvaluators?: boolean;
  // Escala em que a nota final dos projetos aparece (ranking, pós-evento, área pública, relatórios). null/ausente =
  // automática: a escala comum dos formulários com nota do evento; escalas diferentes ⇒ 0 a 10. Só exibição — o
  // ranking é sempre pelo percentual.
  resultMaxScore?: 10 | 100 | null;
  // "Tempo por avaliação" (minutos): liga o cronômetro do avaliador na tela de avaliar. null/ausente = desligado.
  // Só sinaliza ao estourar (segue contando o excedente); livre para mudar a qualquer momento.
  evaluationTimerMinutes?: number | null;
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

/**
 * Padrões do evento para os formulários dele. Ausente/null = vale a preferência pessoal de quem edita
 * (`FormGlobalSettings`); definido = o evento vence. Só `autoVersioningEnabled` é política em tempo de execução
 * (servidor); `defaultQuestionsRequired` vale no builder para perguntas novas e os demais são sementes na CRIAÇÃO do
 * formulário (não reescrevem os existentes). `null` é o "voltar à preferência pessoal" (o PATCH faz merge, então
 * omitir a chave não limparia o valor salvo).
 */
export interface EventFormBuilderSettings {
  autoVersioningEnabled?: boolean | null;
  defaultQuestionsRequired?: boolean | null;
  defaultScoringMode?: "none" | "enabled" | null;
  defaultMaxScore?: number | null;
  defaultSubmissionMode?: "single" | "singleWithRevision" | "multiple" | null;
  defaultConfirmationMessage?: string | null;
  requireJustificationBelowAverage?: boolean | null;
  defaultAverageScore?: number | null; // nota média de referência da justificativa
  showWeightsToEvaluator?: boolean | null;
  allowGeneralComment?: boolean | null;
}

/**
 * Colaboração em tempo real. `presence`: onde mostrar a presença social (quem está online/editando) — só exibição,
 * decidida pelo cliente; ausente = ligado. O acompanhamento dos avaliadores no evento em andamento não depende disto.
 */
export interface EventCollaborationSettings {
  presence?: {
    live?: boolean; // evento em andamento
    edit?: boolean; // edição do evento
    formBuilder?: boolean; // form builder dos formulários do evento
  };
}

/** relatórios — RDN Relatórios §5.1/§7 (tema mínimo, sem ReportTheme próprio) */
export interface EventReportsSettings {
  // avaliador sem canGenerateReports ainda pode gerar relatório "evaluation"
  // da própria avaliação, sempre efêmero (RDN §5.1).
  allowEvaluatorSelfReports?: boolean;
  appearance?: {
    primaryColor?: string | null;
    logoImageId?: string | null;
    logoUrl?: string | null;
    showLogo?: boolean | null;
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
  collaboration?: EventCollaborationSettings;
  reports?: EventReportsSettings;
}