import { Document, Types } from "mongoose";
import { ActivitySeverity, AppActivityEntity, AppActivityKind } from "@app-types/features/activity/activity.types";

/**
 * Campos persistidos de uma AppActivity. Broadcast — sem `userId`, sem
 * `isRead` (leitura via ActivityLastSeen(scope:"global"), ver activity.types.ts).
 */
export interface IAppActivity {
  message: string;
  severity: ActivitySeverity;
  entity: AppActivityEntity;
  activityType: "app";
  kind: AppActivityKind;
}

export type AppActivityDocument = IAppActivity & Document<Types.ObjectId> & { createdAt: Date };
