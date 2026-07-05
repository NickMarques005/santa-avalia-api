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

export interface IPresentationProject {
  presentationId: Types.ObjectId;
  name: string;
  description?: string | null;
  image?: IPresentationImage | null;
  groupMembers: IPresentationProjectMember[];
  formIds: Types.ObjectId[];
  totalGrade?: number | null;
}

export type PresentationProjectDocument = WithDocument<IPresentationProject>;
