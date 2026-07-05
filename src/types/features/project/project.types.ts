import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { WithAudit } from "../../audit/audit.types";

export type ProjectStatus =
  | "draft"
  | "submitted"
  | "presented"
  | "not_presented";

/** Membro do grupo */
export interface ProjectGroupMember {
  id: string;
  name: string;
  email?: string | null;
  ra?: string | null;
  avatar?: string | null;
  avatarId?: string | null;
  isLeader?: boolean;
}

/** Campos básicos do projeto */
export interface ProjectBase {
  id: string;
  name: string;
  description?: string | null;
  image?: { url: string; imageId: string | null } | null;
  groupMembers: ProjectGroupMember[];
  formIds: string[];
  eventId: string;
  disciplineIds?: string[];
  totalGrade?: number | null;
  status?: ProjectStatus;
  submissionDate?: string | null;
}

/** Projeto com audit (createdAt/updatedAt) */
export type Project = WithAudit<WithLifecycle<ProjectBase>>;
