import { WithAudit } from "@app-types/audit/audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import type { Discipline } from "@app-types/features/discipline/discipline.types";

export type PresentationStatus = "draft" | "in_progress" | "finished";

/** Situação do projeto (derivada das avaliações + vez do modo sequencial; não é gravada). */
export type PresentationProjectStatus =
  | "scheduled"
  | "presenting"
  | "presented"
  | "in_progress"
  | "evaluated"
  | "incomplete"
  | "not_evaluated"
  | "no_show";

export interface PresentationImage {
  url: string;
  imageId: string;
}

export interface PresentationPeriod {
  startDate?: string | null;
  endDate?: string | null;
  timezone?: string | null;
}

// =================================
// PARTICIPANTE
// =================================

/** Dados compactos do usuário do app como participante */
export interface PresentationParticipantUser {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  role: string;
}

export interface PresentationParticipant {
  user: PresentationParticipantUser;
  joinedAt: string;
  canManage?: boolean;
}

// =================================
// PROJETO DE APRESENTAÇÃO
// =================================

export interface PresentationProjectMember {
  name: string;
  email?: string | null;
  ra?: string | null;
  isLeader?: boolean;
}

export interface PresentationProject {
  id: string;
  presentationId: string;
  name: string;
  description?: string | null;
  image?: PresentationImage | null;
  groupMembers?: PresentationProjectMember[];
  formIds?: string[];
  /** Cópias vinculadas (id + título) — preenchido pelo service de projetos. */
  forms?: Array<{
    id: string;
    title: string;
    /** Participantes que avaliam este formulário no projeto; vazio = vínculo aberto. */
    evaluatorIds?: string[];
    /** A vaga foi pega por quem avalia (pode desistir), não designada. */
    claimed?: boolean;
    /** Avaliações do par projeto×form (designados, quem pegou, convidados e externos). */
    evaluations?: Array<{
      /** Id do User ou `external:<inviteId>`. */
      evaluatorId: string;
      name: string;
      avatar: string | null;
      isExternal: boolean;
      status: string;
    }>;
    /** A versão da biblioteca mudou depois da cópia. */
    outdated: boolean;
    /** A origem ainda existe publicada (dá para gerar cópia nova). */
    originAvailable: boolean;
    /** Form da biblioteca de onde a cópia saiu — o front usa para saber se um form já está no projeto. */
    originFormId: string | null;
    /** Quem pede pode editar a origem (`canEditForm`) — atalho para o builder e permissão de Atualizar. */
    canEditOrigin: boolean;
    description: string | null;
    themeColor: string | null;
    formSnapshotUrl: string | null;
    questionCount: number;
  }>;
  disciplineIds?: string[];
  status?: PresentationProjectStatus;
  totalGrade?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

// =================================
// APRESENTAÇÃO
// =================================

export interface PresentationBase {
  id: string;
  name: string;
  description?: string | null;
  image?: PresentationImage | null;
  status: PresentationStatus;
  period?: PresentationPeriod | null;
  creatorId: string;
  /** IDs brutos dos participantes (sem populate) */
  participantIds: string[];
  /** Participantes com dados populados (quando solicitado) */
  participants?: PresentationParticipant[];
  projectIds: string[];
  /** Disciplinas próprias da apresentação (Discipline.presentationId) — só no detalhe. */
  disciplines?: Discipline[];
  startedAt?: string | null;
  finishedAt?: string | null;
}

export type Presentation = WithAudit<WithLifecycle<PresentationBase>>;

// =================================
// COMPACT (LISTAGENS)
// =================================

export interface CompactPresentation {
  id: string;
  name: string;
  description?: string | null;
  image?: PresentationImage | null;
  status: PresentationStatus;
  period?: PresentationPeriod | null;
  creatorId: string;
  participantCount: number;
  projectCount: number;
  /** Só na lista "minhas": o usuário gerencia (pode gerar relatório, editar…). */
  canManage?: boolean;
  createdAt?: string;
  updatedAt?: string;
}
