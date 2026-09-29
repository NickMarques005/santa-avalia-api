import { Types } from "mongoose";
import { UserActivityModel } from "../models/userActivity.model";
import {
  ActivityActor,
  ActivitySeverity,
  UserActivityEntity,
  UserActivityKind,
} from "@app-types/features/activity/activity.types";

export type CreateUserActivityData = {
  userId: string | Types.ObjectId;
  kind: UserActivityKind;
  message: string;
  severity: ActivitySeverity;
  entity: UserActivityEntity;
  actor?: ActivityActor;
};

export const createUserActivity = async (data: CreateUserActivityData) => {
  const created = await UserActivityModel.create({ ...data, activityType: "user", isRead: false });
  return created.toObject();
};

export const setUserActivityRead = async (userId: string, activityId: string, isRead: boolean) => {
  return UserActivityModel.findOneAndUpdate({ _id: activityId, userId }, { $set: { isRead } }, { new: true }).lean();
};

export const markAllUserActivityRead = async (userId: string) => {
  return UserActivityModel.updateMany({ userId, isRead: false }, { $set: { isRead: true } });
};
