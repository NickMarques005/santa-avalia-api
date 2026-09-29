import { AppActivityModel } from "../models/appActivity.model";
import { AppActivityEntity, AppActivityKind, ActivitySeverity } from "@app-types/features/activity/activity.types";

export type CreateAppActivityData = {
  kind: AppActivityKind;
  message: string;
  severity: ActivitySeverity;
  entity: AppActivityEntity;
};

export const createAppActivity = async (data: CreateAppActivityData) => {
  const created = await AppActivityModel.create({ ...data, activityType: "app" });
  return created.toObject();
};
