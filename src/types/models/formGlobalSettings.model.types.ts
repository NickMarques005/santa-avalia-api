import { Document, Types } from "mongoose";

/**
 * Preferências globais do usuário para o Form Builder — um documento por
 * usuário (não por form), auto-provisionado com defaults na primeira leitura
 * (ver `formGlobalSettings.repository.ts`, `getOrCreate`).
 */
export type FormGlobalSettingsThemeColor =
  | "blue" | "purple" | "wine" | "red" | "orange"
  | "white" | "green" | "teal" | "indigo" | "yellow";

export type FormGlobalSettingsScoringMode = "none" | "enabled";

export type FormGlobalSettingsSubmissionMode = "single" | "singleWithRevision" | "multiple";

export type FormSessionOnExit = "ask" | "keep" | "close";

export interface IFormGlobalSettings {
  userId: Types.ObjectId;
  /** Desliga a criação automática de versões (`periodic`/`leave`) — versão manual/publish continuam sempre disponíveis. */
  autoVersioningEnabled: boolean;
  /** Novas questões nascem com `required: true` por padrão, em vez de `false`. */
  defaultQuestionsRequired: boolean;
  /** Pede confirmação antes de excluir uma pergunta no builder. */
  confirmBeforeDeleteQuestion: boolean;
  /** Cor de tema aplicada por padrão a formulários novos — `null` = sem tema definido (frontend cai pro azul). */
  defaultThemeColor: FormGlobalSettingsThemeColor | null;
  /** Seed de `settings.experience.showQuestionNumbers` em formulários novos. */
  defaultShowQuestionNumbers: boolean;
  /** Seed de `settings.experience.oneQuestionPerPage` em formulários novos. */
  defaultOneQuestionPerPage: boolean;
  /** Seed de `settings.evaluation.scoringMode` em formulários novos. */
  defaultScoringMode: FormGlobalSettingsScoringMode;
  /** Seed de `settings.evaluation.maxScore` em formulários novos. */
  defaultMaxScore: number;
  /** Seed de `settings.submission.mode` em formulários novos. */
  defaultSubmissionMode: FormGlobalSettingsSubmissionMode;
  /** Seed de `settings.submission.confirmationMessage` em formulários novos. */
  defaultConfirmationMessage: string;
  /** Seed de `settings.notifications.notifyOnSubmission` em formulários novos. */
  defaultNotifyOnSubmission: boolean;
  /** O que acontece com o form aberto ao sair do builder: perguntar no pill, manter o atalho ou fechar (após salvar). */
  formSessionOnExit: FormSessionOnExit;
}

export type FormGlobalSettingsDocument = IFormGlobalSettings & Document<Types.ObjectId>;
