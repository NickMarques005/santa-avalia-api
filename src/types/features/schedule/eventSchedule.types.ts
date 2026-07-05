import { WithAudit } from "@app-types/audit/audit.types";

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
  [k: string]: unknown;
}

export interface EventScheduleBase {
  id: string;
  eventId: string;
  slotId?: string | null;
  slotSnapshot?: unknown;
  startsAt: string;
  endsAt: string;
  timezone?: string | null;
  status: EventScheduleStatus;
  meta?: EventScheduleMeta | null;
}

export type EventSchedule = WithAudit<EventScheduleBase>;
