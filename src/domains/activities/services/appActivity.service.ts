import { createAppActivity } from "../repositories/appActivity.repository";
import { APP_ACTIVITY_SEVERITY_BASE, AppActivityEntity, AppActivityKind } from "@app-types/features/activity/activity.types";

export type RecordAppActivityInput = {
  kind: AppActivityKind;
  message: string;
  entity: AppActivityEntity;
};

/** Persiste uma AppActivity (broadcast). Severity sempre derivada — nunca aceita do chamador. */
export const recordAppActivity = async (input: RecordAppActivityInput) => {
  const severity = APP_ACTIVITY_SEVERITY_BASE[input.kind];

  return createAppActivity({
    kind: input.kind,
    message: input.message,
    severity,
    entity: input.entity,
  });
};
