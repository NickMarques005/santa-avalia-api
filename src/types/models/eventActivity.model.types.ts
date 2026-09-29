import { Document, Types } from "mongoose";
import {
  ActivityActor,
  ActivitySeverity,
  EventActivityEntity,
  EventActivityKind,
  EventActivityResources,
  EventActivityScope,
} from "@app-types/features/activity/activity.types";

/**
 * Campos persistidos de uma EventActivity.
 * Documento imutável — sem lifecycle/audit plugins (não é soft-deletável,
 * não tem updatedBy; o autor da ação já vive em `actor`).
 */
export interface IEventActivity {
  message: string;
  actor?: ActivityActor;
  severity: ActivitySeverity;
  entity: EventActivityEntity;
  activityType: "event";
  kind: EventActivityKind;
  scope: EventActivityScope;
  eventId: Types.ObjectId;
  resources?: EventActivityResources;
  /**
   * Campos de coalescência (RDN "Coalescência de Atividades de Edição
   * Contínua") — só populados para os kinds incrementais (form-updated,
   * form-builder-updated, event-settings-updated). Ausentes em qualquer
   * outro kind (evento discreto, 1 linha por ocorrência, sem sessão).
   */
  resourceKey?: string | null;
  sessionStartedAt?: Date;
  sessionExpiresAt?: Date;
  occurrenceCount?: number;
  contributors?: ActivityActor[];
}

export type EventActivityDocument = IEventActivity &
  Document<Types.ObjectId> & { createdAt: Date };
