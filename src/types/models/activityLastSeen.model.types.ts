import { Document, Types } from "mongoose";
import { ActivityLastSeenScope } from "@app-types/features/activity/activityLastSeen.types";

export interface IActivityLastSeen {
  userId: Types.ObjectId;
  scope: ActivityLastSeenScope;
  eventId?: Types.ObjectId | null;
  lastSeenAt: Date;
  lastSeenActivityId?: Types.ObjectId | null;
  unmarkedActivityIds: string[];
  readActivityIds: string[];
}

export type ActivityLastSeenDocument = IActivityLastSeen & Document<Types.ObjectId>;
