import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "./buildActivityActor.helper";
import { recordEventActivity } from "../services/eventActivity.service";
import { EventActivityKind, EventActivityScope } from "@app-types/features/activity/activity.types";

/**
 * 1 única EventActivity resumindo uma operação em lote (bulk delete/archive)
 * — usado pelos `deleteMany*`/`archiveMany*` de Discipline/Form/Project no
 * lugar de deixar cada item individual gravar sua própria linha (ver
 * `skipActivity` nos respectivos `notify*Change`). Best-effort, mesmo
 * espírito de `notify*Change` — nunca derruba a resposta da request.
 */
export const recordBulkActivity = async (
  eventId: string,
  actorUid: string | null | undefined,
  kind: EventActivityKind,
  scope: EventActivityScope,
  message: string,
): Promise<void> => {
  try {
    const actingUser = actorUid ? await userRepo.findUserByUid(actorUid) : null;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    await recordEventActivity({
      eventId,
      kind,
      scope,
      message,
      entity: { type: scope },
      actor,
    });
  } catch (err) {
    console.error("(recordBulkActivity) Falha ao registrar activity:", err);
  }
};
