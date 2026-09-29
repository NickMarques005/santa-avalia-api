import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import { AuditableDocument } from "./audit.types";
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
