import { Types } from "mongoose";
import { AuditableDocument } from "./audit.types";
import { WithDocument } from "./generic.model.types";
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

export interface IPresentationProjectTimer {
  runningSince?: Date | null;
  accumulatedMs?: number;
  updatedById?: Types.ObjectId | null;
  updatedByName?: string | null;
  updatedAt?: Date | null;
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
  timer?: IPresentationProjectTimer | null;
}

export type PresentationProjectDocument = WithDocument<IPresentationProject>;
