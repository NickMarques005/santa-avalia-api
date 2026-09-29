import { ActivityActor } from "@app-types/features/activity/activity.types";
import { NotificationAppUser } from "@app-types/features/notification/notification.types";

/** ActivityActor e NotificationAppUser quase coincidem — só falta descartar `username`. */
export const toNotificationAppUser = (actor: ActivityActor): NotificationAppUser => ({
  id: actor.id,
  name: actor.name,
  avatarUrl: actor.avatarUrl ?? undefined,
});
