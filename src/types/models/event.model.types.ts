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
  description?: string | null;
  period?: EventPeriod | null;
  location?: EventLocation | null;
  image?: EventImage | null;
  organizerIds?: Types.ObjectId[]; // ids dos usuários organizadores (ObjectId)
  memberIds: Types.ObjectId[]; // participantes / membros do evento (ObjectId)
  disciplineIds?: Types.ObjectId[]; // disciplinas vinculadas
  projectIds?: Types.ObjectId[]; // projetos vinculados
  settings?: EventSettings | null;
  isPublished: boolean;
  isFeatured: boolean;
  status?: EventStatus | null;
}

/**
 * Documento mongoose para evento.
 * - AuditableDocument adiciona createdAt/updatedAt (via audit plugin)
 * - WithLifecycle adiciona campos isDeleted/isArchived/isActive etc.
 */
export type AcademicEventDocument = AuditableDocument<
  WithLifecycle<IAcademicEvent>
>;

/**
 * EVENT SCHEDULE
 */

export type EventScheduleStatus =
  | "scheduled"
  | "started"
  | "completed"
  | "cancelled"
  | "failed";

export interface EventScheduleMeta {
  location?: string | null;
  meetingLink?: string | null;
  note?: string | null;
  [k: string]: any;
}

/**
 * EventSchedule - documento que representa uma ocorrência agendada (occurrence)
 */
export interface IEventSchedule {
  eventId: string | Types.ObjectId; // referência ao evento
  slotId?: string | null; // opcional: id do slot que originou
  slotSnapshot?: any | null; // snapshot do slot (denormalizado) para histórico
  startsAt: Date; // data em UTC
  endsAt: Date; // data em UTC
  timezone?: string | null; // IANA timezone do slot/period (para display)
  status: EventScheduleStatus;
  meta?: EventScheduleMeta | null; // roomId, meetingLink, etc
}

export type EventScheduleDocument = AuditableDocument<IEventSchedule>;
