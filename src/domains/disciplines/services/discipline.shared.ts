import { Discipline, DisciplineComputedFields } from "@app-types/features/discipline/discipline.types";
import { Types } from "mongoose";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { EventActivityKind } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { withAvatarUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import * as projectRepo from "@domains/projects/repositories/project.repository";

export const fmt = createEntityFormatter<Discipline>(withAvatarUrl);

/**
 * EventActivity + socket kind:"resource" para mudanças em Discipline.
 * Best-effort/fire-and-forget — nunca deve derrubar a resposta da request.
 * Disciplinas sem eventId (fora de escopo desta tarefa) não emitem nada, já
 * que não há room de evento pra transmitir.
 */
export const notifyDisciplineChange = async (
  discipline: Discipline,
  userId: string | null | undefined,
  subType: EventResourceSubType,
  kind: EventActivityKind,
  message: string,
  opts?: { skipActivity?: boolean },
) => {
  if (!discipline.eventId) return;
  try {
    const actingUser = userId ? await userRepo.findUserByUid(userId) : null;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    // skipActivity: usado pelo bulk (deleteManyDisciplinesService), que grava
    // 1 única EventActivity resumindo o lote inteiro em vez de 1 por item.
    if (!opts?.skipActivity) {
      await recordEventActivity({
        eventId: discipline.eventId,
        kind,
        scope: "discipline",
        message,
        entity: { type: "discipline", label: discipline.name },
        actor,
        resources: { disciplineId: discipline.id },
      });
    }

    emitResourceSocket(
      discipline.eventId,
      "discipline",
      subType,
      discipline.id,
      actor?.id ?? userId ?? "system",
      subType === "discipline_deleted" ? undefined : discipline,
    );
  } catch (err) {
    console.error("(notifyDisciplineChange) Falha ao registrar activity/emitir socket:", err);
  }
};

/** Contagem de projetos vinculados — nunca gravada como campo, sempre calculada na leitura. */
export const computeDisciplineFields = async (
  disciplineId: string,
): Promise<DisciplineComputedFields> => {
  const projectsCount = Types.ObjectId.isValid(disciplineId)
    ? await projectRepo.countActiveProjectsByDiscipline(disciplineId)
    : 0;
  // Não há hoje vínculo avaliador↔disciplina persistido em lugar nenhum do
  // backend — retornar undefined explicitamente em vez de inventar uma
  // contagem sem fonte de dados real.
  return { projectsCount, evaluatorsCount: undefined };
};
