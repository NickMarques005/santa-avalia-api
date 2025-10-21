
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { WithAudit } from "../../audit/audit.types";

export type ProjectStatus = "draft" | "submitted" | "presented" | "not_presented";

/** Membro do grupo */
export interface ProjectGroupMember {
  id: string;
  name: string;
  email?: string | null;
  ra?: string | null;      // registro acadêmico (caso necessário)
  avatar?: string | null;
  isLeader?: boolean;
}

/** Campos básicos do projeto */
export interface ProjectBase {
  id: string;
  name: string;
  description?: string | null;
  groupMembers: ProjectGroupMember[];
  formIds: string[];       // forms aplicados ao projeto
  eventId: string;         // evento
  disciplineIds?: string[]; // disciplinas relacionadas
  totalGrade?: number | null;
  status?: ProjectStatus;
  submissionDate?: string | null; // ISO string
}

/** Projeto com audit (createdAt/updatedAt) */
export type Project = WithAudit<WithLifecycle<ProjectBase>>;