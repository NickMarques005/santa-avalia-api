import { Project } from "@app-types/features/project/project.types";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { withAvatarUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";

export const fmt = createEntityFormatter<Project>(withAvatarUrl);

/**
 * EventActivity + socket kind:"resource" para mudanças em Project.
 * Best-effort — nunca derruba a resposta da request.
 */
export const notifyProjectChange = async (
  project: Project,
  userId: string | null | undefined,
  subType: EventResourceSubType,
  kind: EventActivityKind,
  message: string,
  opts?: { skipActivity?: boolean },
) => {
  try {
    const actingUser = userId ? await userRepo.findUserByUid(userId) : null;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    // skipActivity: usado pelo bulk (deleteManyProjectsService/
    // archiveManyProjectsService), que grava 1 única EventActivity resumindo
    // o lote inteiro em vez de 1 por item.
    if (!opts?.skipActivity) {
      await recordEventActivity({
        eventId: project.eventId,
        kind,
        scope: "project",
        message,
        entity: { type: "project", label: project.name },
        actor,
        resources: { projectId: project.id },
      });
    }

    emitResourceSocket(
      project.eventId,
      "project",
      subType,
      project.id,
      actor?.id ?? userId ?? "system",
      subType === "project_deleted" ? undefined : project,
    );
  } catch (err) {
    console.error("(notifyProjectChange) Falha ao registrar activity/emitir socket:", err);
  }
};
