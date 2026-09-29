import { createUserActivity } from "../repositories/userActivity.repository";
import {
  ActivityActor,
  USER_ACTIVITY_SEVERITY_BASE,
  UserActivityEntity,
  UserActivityKind,
} from "@app-types/features/activity/activity.types";

export type RecordUserActivityInput = {
  userId: string;
  kind: UserActivityKind;
  message: string;
  entity: UserActivityEntity;
  actor?: ActivityActor;
};

/**
 * Persiste uma UserActivity. Severity é sempre derivada aqui — nunca aceita
 * do chamador — mesma convenção de recordEventActivity. Best-effort: chamador
 * decide se propaga ou engole falha (uso típico é fire-and-forget).
 */
export const recordUserActivity = async (input: RecordUserActivityInput) => {
  const severity = USER_ACTIVITY_SEVERITY_BASE[input.kind];

  return createUserActivity({
    userId: input.userId,
    kind: input.kind,
    message: input.message,
    severity,
    entity: input.entity,
    actor: input.actor,
  });
};
