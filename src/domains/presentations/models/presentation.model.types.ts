import { Types } from "mongoose";
import { AuditableDocument } from "../../../types/mongoose/auditableDocument.types";
import { WithDocument } from "../../../types/mongoose/withDocument.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { PresentationStatus } from "@app-types/features/presentation/presentation.types";

export interface IPresentationParticipant {
  userId: Types.ObjectId;
  joinedAt: Date;
  canManage: boolean;
}

export interface IPresentationImage {
  url: string;
  imageId: string;
}

export interface IPresentationPeriod {
  startDate?: Date | null;
  endDate?: Date | null;
  timezone?: string | null;
}

export interface IPresentationSettings {
  evaluation?: {
    mode?: "free" | "sequential";
    projectTimerMinutes?: number | null;
    allowEditAfterSubmit?: boolean;
  };
  grading?: {
    maxGrade?: number;
    passingGrade?: number | null;
    syncFormGrades?: boolean;
    formWeights?: { formId: Types.ObjectId; weight: number }[] | null;
  };
  forms?: {
    allowGeneralComment?: boolean | null;
  };
}

export interface IPresentation {
  name: string;
  description?: string | null;
  image?: IPresentationImage | null;
  status: PresentationStatus;
  period?: IPresentationPeriod | null;
  creatorId: Types.ObjectId;
  participants: IPresentationParticipant[];
  projectIds: Types.ObjectId[];
  startedAt?: Date | null;
  finishedAt?: Date | null;
  /** Premiação divulgada aos participantes; `null` = só a gestão vê. */
  awardsPublishedAt?: Date | null;
  settings?: IPresentationSettings;
  currentProjectId?: Types.ObjectId | null;
  presentedProjectIds?: Types.ObjectId[];
}

export type PresentationDocument = AuditableDocument<WithLifecycle<IPresentation>>;

// =================================
// PROJETO DE APRESENTAÇÃO
// =================================

export interface IPresentationProjectMember {
  name: string;
  email?: string | null;
  ra?: string | null;
  isLeader?: boolean;
}

/**
 * Quem avalia um formulário (vínculo projeto×form) do projeto. Sem entrada = vínculo ABERTO: qualquer participante
 * pode pegar. `claimed` = a vaga foi pega por quem avalia (pode desistir); senão foi designada pela gestão.
 */
export interface IPresentationFormEvaluators {
  formId: Types.ObjectId;
  evaluatorIds: Types.ObjectId[];
  claimed?: boolean;
}

export interface IPresentationProject {
  presentationId: Types.ObjectId;
  name: string;
  description?: string | null;
  image?: IPresentationImage | null;
  groupMembers: IPresentationProjectMember[];
  formIds: Types.ObjectId[];
  /** Disciplinas da própria apresentação a que o projeto pertence (Discipline.presentationId). */
  disciplineIds: Types.ObjectId[];
  totalGrade?: number | null;
  formEvaluators?: IPresentationFormEvaluators[];
}

export type PresentationProjectDocument = WithDocument<IPresentationProject>;
