import { ForbiddenError } from "@utils/errors";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { eventPresence } from "@resources/socket/presence/eventPresence";
import { LiveAlertsResponse } from "../dtos/eventLiveAlerts.dto";
import { LIVE_ABSENT_AFTER_MS, LiveAlertsInput, deriveLiveAlerts } from "../helpers/eventLiveAlerts.helper";
import { loadLiveEvaluationGroups, resolveLiveEvaluationScope } from "./eventLiveEvaluations.service";

/**
 * A presença vive no Redis. Se ele não responder devolve `null` — e os alertas de ausência são SUPRIMIDOS: sem
 * presença, "todo mundo está offline" seria um alarme falso para o evento inteiro.
 */
const loadPresenceState = async (eventId: string): Promise<LiveAlertsInput["presence"]> => {
  try {
    const [snapshot, lastSeenAt] = await Promise.all([
      eventPresence.getPresenceSnapshot(eventId),
      eventPresence.getLastSeenByUser(eventId),
    ]);
    return { onlineIds: new Set(snapshot.onlineMembers.map((member) => member.id)), lastSeenAt };
  } catch (err) {
    console.error("(eventLiveAlerts) Falha ao ler a presença do evento:", err);
    return null;
  }
};

/**
 * `GET /events/:id/live/alerts` — só para quem vê o andamento de todos os avaliadores (organizador e quem gerencia
 * avaliações/recursos): são informação de gestão. Calculado na leitura, sem job.
 */
export const getLiveAlerts = async (event: AcademicEvent, uid: string): Promise<LiveAlertsResponse> => {
  if (resolveLiveEvaluationScope(event, uid).scoped) {
    throw new ForbiddenError("Sem permissão para ver os alertas do evento.", "INSUFFICIENT_EVENT_PERMISSION");
  }

  const inProgress = event.status === "in_progress";
  const [groups, presence] = inProgress
    ? await Promise.all([
        loadLiveEvaluationGroups(event, { scoped: false, evaluatorId: null }, null).then((result) => result.groups),
        loadPresenceState(event.id),
      ])
    : [[], null];

  const now = new Date();
  const alerts = deriveLiveAlerts({
    now,
    eventStatus: event.status,
    groups,
    presence,
    lastTransitionError: event.lifecycle?.lastTransitionError ?? null,
  });

  return {
    alerts,
    generatedAt: now.toISOString(),
    absentAfterMinutes: LIVE_ABSENT_AFTER_MS / 60_000,
    presenceAvailable: !inProgress || presence !== null,
  };
};
