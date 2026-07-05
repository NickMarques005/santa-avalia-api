import { WithAudit } from "@app-types/audit/audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

export type PresentationStatus = "draft" | "in_progress" | "finished";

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
  createdAt?: string;
  updatedAt?: string;
}
