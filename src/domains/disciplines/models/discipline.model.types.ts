import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";
import { AuditableDocument } from "../../../types/mongoose/auditableDocument.types";
import { WithSoftDelete } from "@app-types/lifecycle/lifecycle.types";

/**
 * Campos persistidos para uma Discipline
 */
export interface IDiscipline {
  name: string;
  description?: string | null;
  isTemplate?: boolean;
  templateId?: string | null;
  // valores "canônicos" do template no momento da criação/aplicação — precisa
  // dos campos completos pra reavaliar isTemplate numa edição posterior (ver
  // updateDisciplineService). TemplateDiscipline não tem `image`, só avatarUrl.
  templateSnapshot?:
    | {
        id?: string;
        name?: string;
        createdAt?: string;
        description?: string;
        avatarUrl?: string | null;
        academicResponsibles?: AcademicResponsible[];
      }
    | null;
  eventId?: string | null;
  /** Disciplina própria de uma apresentação (exclusivo com eventId). */
  presentationId?: string | null;
  image?: { url: string; imageId: string | null } | null;
  /** Informativo — não aciona nenhum comportamento (não é avaliador, não é orientador). */
  academicResponsibles?: AcademicResponsible[];
}

export type DisciplineDocument = AuditableDocument<WithSoftDelete<IDiscipline>>;