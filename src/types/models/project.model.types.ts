import { Types } from "mongoose";
import { AuditableDocument } from "@app-types/models/audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { ProjectStatus } from "@app-types/features/project/project.types";

/** membro do grupo (persistido) */
export interface IProjectGroupMember {
  name: string;
  email?: string | null;
  ra?: string | null;
  avatar?: string | null;
  avatarId?: string | null;
  isLeader?: boolean;
}

/** Project persistido */
export interface IProject {
  name: string;
  description?: string | null;
  image?: { url: string; imageId: string | null } | null;
  groupMembers: IProjectGroupMember[];
  eventId: Types.ObjectId | string;
  disciplineIds?: (Types.ObjectId | string)[];
  formIds?: (Types.ObjectId | string)[];
  evaluationIds?: (Types.ObjectId | string)[];
  totalGrade?: number | null;
  status: ProjectStatus;
  submissionDate?: Date | null;
  isPublished: boolean;
  publishedAt?: Date | null;
}

/** Documento mongoose — inclui createdAt/updatedAt via WithDocument e audit + lifecycle */
export type ProjectDocument = AuditableDocument<WithLifecycle<IProject>>;