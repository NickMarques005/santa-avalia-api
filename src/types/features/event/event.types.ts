import { WithAudit } from "@app-types/audit/audit.types";
import { EventPeriod } from "../period/period.types";
import { EventSettings } from "./event.settings.types";
import { EventImage, EventLocation, EventStatus } from "./event.structure.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

export interface AcademicEventBase {
  id: string;
  name: string;
  slug?: string;
  shortDescription?: string;
  description?: string;
  period?: EventPeriod;
  location?: EventLocation | null;
  image?: EventImage | null;
  organizerIds?: string[];
  memberIds: string[];
  disciplineIds?: string[];
  projectIds?: string[];
  settings?: EventSettings;
  isPublished: boolean;
  status?: EventStatus;
}

export type AcademicEvent = WithAudit<WithLifecycle<AcademicEventBase>>;  // auditoria (createdAt, updatedAt) e lifecycle (delete/archive)
