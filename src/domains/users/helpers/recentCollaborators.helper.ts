export interface RecentLink {
  userId: string;
  eventId: string;
  /** Quando a pessoa entrou no evento (ms). */
  at: number;
}

export interface RankedCollaborator {
  userId: string;
  /** Eventos da pessoa, do mais recente ao mais antigo (um por evento). */
  events: { eventId: string; at: number }[];
}

/**
 * Agrupa os vínculos por pessoa e ordena do mais recente ao mais antigo. A recência de uma pessoa é a sua entrada
 * mais recente; quem está duas vezes no mesmo evento (organizador e membro) conta uma vez, com a data mais nova.
 * Empate de data desempata por id, para a ordem ser estável entre chamadas.
 */
export const rankRecentCollaborators = (links: RecentLink[]): RankedCollaborator[] => {
  const byUser = new Map<string, Map<string, number>>();
  for (const { userId, eventId, at } of links) {
    const events = byUser.get(userId) ?? new Map<string, number>();
    events.set(eventId, Math.max(events.get(eventId) ?? 0, at));
    byUser.set(userId, events);
  }

  return [...byUser.entries()]
    .map(([userId, events]) => ({
      userId,
      events: [...events.entries()]
        .map(([eventId, at]) => ({ eventId, at }))
        .sort((a, b) => b.at - a.at || a.eventId.localeCompare(b.eventId)),
    }))
    .sort((a, b) => b.events[0].at - a.events[0].at || a.userId.localeCompare(b.userId));
};
