import { EventPresenceMember } from "@app-types/features/event/event.presence.types";

/**
 * Presença de eventos em memória local do processo — funciona enquanto o
 * Socket.IO roda numa única instância. Se o servidor escalar horizontalmente
 * (múltiplos processos/instâncias), cada um só enxerga os sockets que estão
 * conectados nele, e onlineCount/onlineMembers ficam incompletos entre
 * instâncias — precisaria de um adapter compartilhado (ex: @socket.io/redis-adapter)
 * pra esse Map virar estado compartilhado. Não há adapter configurado hoje
 * (ver resources/socket/index.ts), então isso é consistente com a infra atual.
 *
 * Dedup por usuário, não por socket: um mesmo usuário com o evento aberto em
 * várias abas gera vários sockets — cada um soma ao mesmo PresenceEntry.sockets,
 * e o usuário só "sai" quando o último socket dele fecha.
 */
interface PresenceEntry extends EventPresenceMember {
  sockets: Set<string>;
}

// eventId -> userId -> PresenceEntry
const presenceByEvent = new Map<string, Map<string, PresenceEntry>>();
// socketId -> Set<eventId> — índice reverso pra limpar tudo no disconnect,
// que não sabe de quais eventos aquele socket participava.
const eventsBySocket = new Map<string, Set<string>>();

export const addPresence = (
  eventId: string,
  user: EventPresenceMember,
  socketId: string,
): void => {
  let users = presenceByEvent.get(eventId);
  if (!users) {
    users = new Map();
    presenceByEvent.set(eventId, users);
  }

  let entry = users.get(user.id);
  if (!entry) {
    entry = { ...user, sockets: new Set() };
    users.set(user.id, entry);
  }
  entry.sockets.add(socketId);

  let events = eventsBySocket.get(socketId);
  if (!events) {
    events = new Set();
    eventsBySocket.set(socketId, events);
  }
  events.add(eventId);
};

/**
 * Remove um socket da presença. Sem `eventId`, remove de todos os eventos em
 * que esse socket estava (uso no disconnect). Retorna os eventIds cuja
 * presença mudou — pra o caller broadcastar só o necessário.
 */
export const removeSocket = (socketId: string, eventId?: string): string[] => {
  const events = eventsBySocket.get(socketId);
  if (!events) return [];

  const targets = eventId ? [eventId] : Array.from(events);
  const affected: string[] = [];

  for (const id of targets) {
    const users = presenceByEvent.get(id);
    if (!users) {
      events.delete(id);
      continue;
    }

    for (const [userId, entry] of users) {
      if (!entry.sockets.has(socketId)) continue;
      entry.sockets.delete(socketId);
      if (entry.sockets.size === 0) users.delete(userId);
      affected.push(id);
      break; // socket só pode estar associado a um userId por evento
    }

    if (users.size === 0) presenceByEvent.delete(id);
    events.delete(id);
  }

  if (events.size === 0) eventsBySocket.delete(socketId);

  return affected;
};

export const getPresenceSnapshot = (
  eventId: string,
): { onlineCount: number; onlineMembers: EventPresenceMember[] } => {
  const users = presenceByEvent.get(eventId);
  if (!users) return { onlineCount: 0, onlineMembers: [] };

  const onlineMembers = Array.from(users.values()).map(({ id, name, avatar }) => ({
    id,
    name,
    avatar,
  }));

  return { onlineCount: onlineMembers.length, onlineMembers };
};
