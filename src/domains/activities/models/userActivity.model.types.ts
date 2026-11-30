import { Document, Types } from "mongoose";
import {
  ActivityActor,
  ActivitySeverity,
  UserActivityEntity,
  UserActivityKind,
} from "@app-types/features/activity/activity.types";

/**
 * Campos persistidos de uma UserActivity. Documento imutável quanto ao
 * conteúdo — só `isRead` muda depois de criado (1 dono, sem contention).
 */
export interface IUserActivity {
  userId: Types.ObjectId;
  message: string;
  actor?: ActivityActor;
  severity: ActivitySeverity;
  entity: UserActivityEntity;
  activityType: "user";
  kind: UserActivityKind;
  isRead: boolean;
}

export type UserActivityDocument = IUserActivity & Document<Types.ObjectId> & { createdAt: Date };
