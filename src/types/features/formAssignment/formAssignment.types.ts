import { WithAudit } from "@app-types/audit/audit.types";

export type FormAssignmentAccessMode = "restricted" | "open";

export interface FormAssignedEvaluator {
  userId: string;
  name: string;
  avatarUrl?: string | null;
  role: string;
  scheduledAt?: string | null;
  /** Peso deste avaliador na consolidação entre avaliadores (weightedMean) — Tarefa 4, Fase B. */
  consolidationWeight?: number | null;
}

export interface FormAssignmentBase {
  id: string;
  formId: string;
  projectId: string;
  eventId: string;
  gradedEvaluators: FormAssignedEvaluator[];
  accessMode: FormAssignmentAccessMode;
  openEvaluatorsLimit?: number | null;
  restrictedToSessionPeriod: boolean;
  relativeWeight?: number | null;
}

export type FormAssignment = WithAudit<FormAssignmentBase>;

/**
 * Linha denormalizada de `GET /events/:eventId/form-assignments` (RDN
 * Sessões do Evento, checklist de backend #1) — junta FormAssignment + dados
 * de exibição do Form + do Project + a designação atual (via
 * ProjectSessionAssignment), pra alimentar sidebar/banners/checagem de
 * conflito do frontend com uma única fonte de dados (evita N+1).
 */
export interface SessionFormAssignmentItem {
  assignmentId: string;
  formId: string;
  formTitle: string;
  formSnapshotUrl?: string;
  formThemeColor?: string;
  formStatus?: string;
  accessMode: FormAssignmentAccessMode;
  openEvaluatorsLimit?: number | null;
  restrictedToSessionPeriod: boolean;
  relativeWeight?: number | null;
  gradedEvaluators: FormAssignedEvaluator[];
  projectId: string;
  projectName: string;
  projectAvatarUrl?: string;
  /** null = não designado a nenhuma sessão. */
  currentSessionId: string | null;
  /** Só no detalhe de 1 vínculo: avaliadores com avaliação iniciada/concluída — não podem ser removidos dele. */
  startedEvaluatorIds?: string[];
}
