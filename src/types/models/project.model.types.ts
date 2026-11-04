import { Types } from "mongoose";
import { AuditableDocument } from "@app-types/models/audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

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
  /** Identificador público `{nome}-{hash8}` (RDN de slugs). Opcional só até o backfill dos projetos antigos. */
  slug?: string;
  /** Slugs anteriores (só após publicação) — a API pública resolve e devolve o `canonicalSlug`. */
  slugHistorico?: string[];
  description?: string | null;
  image?: { url: string; imageId: string | null } | null;
  groupMembers: IProjectGroupMember[];
  eventId: Types.ObjectId | string;
  disciplineIds?: (Types.ObjectId | string)[];
  formIds?: (Types.ObjectId | string)[];
  evaluationIds?: (Types.ObjectId | string)[];
  totalGrade?: number | null;
  totalGradeUpdatedAt?: Date | null;
  submissionDate?: Date | null;
  isPublished: boolean;
  publishedAt?: Date | null;
}

/** Documento mongoose — inclui createdAt/updatedAt via WithDocument e audit + lifecycle */
export type ProjectDocument = AuditableDocument<WithLifecycle<IProject>>;