import { WithAudit } from "@app-types/audit/audit.types";
import { WithSoftDelete } from "@app-types/lifecycle/lifecycle.types";
import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";

export interface DisciplineBase {
  id: string;
  name: string;
  description?: string;
  isTemplate?: boolean;
  templateId?: string;            // referência ao template usado (se houver) — só rastreabilidade
  eventId?: string;               // evento ao qual pertence
  image?: { url: string; imageId: string | null } | null;
  /** Computado na leitura a partir de `image.url` (ver withAvatarUrl) — nunca persistido. */
  avatarUrl?: string | null;
  /** Informativo — não é avaliador, não é orientador, não aciona comportamento. */
  academicResponsibles?: AcademicResponsible[];
}

export type Discipline = WithAudit<WithSoftDelete<DisciplineBase>>;

/** Calculados pelo backend a cada leitura — nunca armazenados como campo persistido. */
export interface DisciplineComputedFields {
  projectsCount: number;
  evaluatorsCount?: number;
}

export type DisciplineWithComputed = Discipline & DisciplineComputedFields;