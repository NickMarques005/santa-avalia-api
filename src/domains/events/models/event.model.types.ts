import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { AuditableDocument } from "../../../types/mongoose/auditableDocument.types";
import { EventSettings } from "@app-types/features/event/event.settings.types";
import {
  EventImage,
  EventLocation,
  EventStatus,
} from "@app-types/features/event/event.structure.types";
import { EventPeriod } from "@app-types/features/period/period.types";
import { Types } from "mongoose";

/**
 * Campos persistidos para o evento acadêmico.
 * - Use `AcademicEventDocument` quando for tipar o Schema/Model (inclui audit + lifecycle).
 */
/**
 * Estado operacional do ciclo de vida — o que o agendador/transições precisam lembrar entre execuções.
 * Sempre zerado ao despublicar (`unpublishEvent`), para que republicar refaça os efeitos de início/fim.
 */
export interface IEventLifecycleState {
  /** Efeitos de início (avaliações criadas + activity/socket/notificações) concluídos — marcador de idempotência. */
  startEffectsDoneAt?: Date | null;
  /** Idem para o encerramento (formulários arquivados, relatórios `on_event_complete`, notificações). */
  endEffectsDoneAt?: Date | null;
  /** Resultados congelados no encerramento: recálculo final + snapshot de fechamento concluídos — set-once. Depois dele, mudança de nota = "revisado". */
  rankFrozenAt?: Date | null;
  /** Resultados liberados pelo organizador — decisão separada do encerramento; reversível ("retirar"). Só evento `completed`. */
  resultsPublishedAt?: Date | null;
  /** Quem liberou (informativo; o histórico completo fica nas EventActivity `event-results-*`). */
  resultsPublishedBy?: Types.ObjectId | string | null;
  /** Avisos #19/#21 já disparados (set-once): retirar e republicar os resultados não notifica de novo. */
  resultsNoticeSentAt?: Date | null;
  /** Última vez que os jobs BullMQ foram (re)criados a partir do Mongo. */
  jobsSyncedAt?: Date | null;
  /** Última transição automática que falhou após esgotar as tentativas — some quando a transição conclui. */
  lastTransitionError?: {
    kind: "start" | "complete";
    message: string;
    at: Date;
    attempts: number;
  } | null;
  cancelledAt?: Date | null;
  cancelReason?: string | null;
  /** Última prorrogação (o histórico completo fica nas EventActivity `event-extended`). */
  lastExtension?: {
    previousEndAt: Date;
    newEndAt: Date;
    reason: string;
    at: Date;
  } | null;
}

export interface IAcademicEvent {
  name: string;
  shortDescription?: string | null;
  slug?: string;
  slugHistorico?: string[];
  description?: string | null;
  period?: EventPeriod | null;
  /**
   * Derivados de period/slots, recalculados sempre que period muda (ver
   * effectiveEventDates.helper.ts). Não editáveis diretamente — existem para
   * permitir sort/filter/status eficientes sem resolver recorrência em tempo de leitura.
   */
  effectiveStartAt?: Date | null;
  effectiveEndAt?: Date | null;
  /**
   * Fim prorrogado pelo organizador (`POST /events/:id/extend`). Quando presente e posterior a `effectiveEndAt`,
   * é o fim que vale para agendar/encerrar (ver `getScheduledEndAt`). Não mexe em slots/sessões.
   */
  extendedEndAt?: Date | null;
  /** Momento real em que o evento passou a `in_progress` (automático ou manual). */
  actualStartAt?: Date | null;
  /** Momento real em que o evento passou a `completed` (automático ou manual). */
  actualEndAt?: Date | null;
  lifecycle?: IEventLifecycleState;
  location?: EventLocation | null;
  image?: EventImage | null;
  organizerIds?: Types.ObjectId[]; // ids dos usuários organizadores (ObjectId)
  memberIds: Types.ObjectId[]; // participantes / membros do evento (ObjectId)
  disciplineIds?: Types.ObjectId[]; // disciplinas vinculadas
  projectIds?: Types.ObjectId[]; // projetos vinculados
  settings?: EventSettings | null;
  isPublished: boolean;
  publishedAt?: Date | null;
  isFeatured: boolean;
  status?: EventStatus | null;
  /**
   * Guarda idempotência dos toasts de "marco"/"fase" concluídos
   * (EventMainTask — checklist automático de progresso, sempre calculado ao
   * vivo em computeEventMainTaskStatuses, nunca a fonte de verdade). Só
   * evita re-disparar a celebração; nunca lido pra decidir o progresso em si.
   */
  completedMainTasks?: string[];
  completedMainPhases?: number[];
}

/**
 * Documento mongoose para evento.
 * - AuditableDocument adiciona createdAt/updatedAt (via audit plugin)
 * - WithLifecycle adiciona campos isDeleted/isArchived/isActive etc.
 */
export type AcademicEventDocument = AuditableDocument<
  WithLifecycle<IAcademicEvent>
>;
