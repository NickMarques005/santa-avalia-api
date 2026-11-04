import { WithAudit } from "@app-types/audit/audit.types";
import { EventPeriod } from "../period/period.types";
import { EventSettings } from "./event.settings.types";
import { EventImage, EventLocation, EventStatus } from "./event.structure.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { UserRoleType } from "@app-types/user/role.types";

export interface EventMember {
  id: string;
  uid: string;
  name: string;
  avatar?: string | null;
  role: UserRoleType;
  isOrganizer?: boolean;
}

export interface AcademicEventBase {
  id: string;
  name: string;
  slug?: string;
  shortDescription?: string;
  description?: string;
  period?: EventPeriod;
  /**
   * Derivados de period/slots, recalculados sempre que period muda (ver
   * effectiveEventDates.helper.ts). Não editáveis diretamente — existem para
   * permitir sort/filter/status eficientes sem precisar resolver recorrência
   * em tempo de leitura.
   */
  effectiveStartAt?: string | null; // ISO 8601 completo, com hora
  effectiveEndAt?: string | null; // ISO 8601 completo, com hora
  /** Fim prorrogado (Fase 2) — o fim que vale é `extendedEndAt` quando posterior a `effectiveEndAt`. */
  extendedEndAt?: string | null;
  /** Início/fim reais (automáticos ou manuais) — `null` enquanto a transição não aconteceu. */
  actualStartAt?: string | null;
  actualEndAt?: string | null;
  lifecycle?: {
    jobsSyncedAt?: string | null;
    lastTransitionError?: { kind: "start" | "complete"; message: string; at: string; attempts: number } | null;
    cancelledAt?: string | null;
    cancelReason?: string | null;
    /** Resultados congelados no encerramento (Fase 5). */
    rankFrozenAt?: string | null;
    /** Resultados liberados ao público/participantes (Fase 6); ausente/`null` = não publicados. */
    resultsPublishedAt?: string | null;
    lastExtension?: { previousEndAt: string; newEndAt: string; reason: string; at: string } | null;
  };
  location?: EventLocation | null;
  image?: EventImage | null;
  organizerIds: string[];
  memberIds: string[];
  disciplineIds?: string[];
  projectIds?: string[];
  settings?: EventSettings;
  isPublished: boolean;
  publishedAt?: string | null;
  status?: EventStatus;
  // campos populados pelo backend — nao persistidos diretamente
  members?: EventMember[];
  organizers?: EventMember[];
}

export type AcademicEvent = WithAudit<WithLifecycle<AcademicEventBase>>;  // auditoria (createdAt, updatedAt) e lifecycle (delete/archive)
