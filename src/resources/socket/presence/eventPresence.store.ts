import { EventPresenceMember } from "@app-types/features/event/event.presence.types";

/**
 * Presença de eventos COMPARTILHADA entre instâncias (Redis), no lugar do Map em memória: com o Redis adapter do
 * Socket.IO já ativo, cada instância só enxergaria os próprios sockets e `onlineCount` ficaria incompleto.
 *
 * Layout (o Redis é descartável — ver `resources/maintenance`):
 *  - `presence:event:{id}`  hash, campo `{userId}:{socketId}` → JSON `{name, avatar, at}`. Um campo por SOCKET, então
 *    cada instância só mexe nos seus; a deduplicação por usuário (várias abas) é feita na leitura.
 *  - `lastseen:event:{id}`  hash, campo `userId` → ms da última vez visto (entrada, batimento ou saída). Sobrevive à
 *    queda do usuário: é o que permite o alerta "ausente há X min".
 *
 * Como se cura: cada instância mantém um registro LOCAL dos próprios sockets e reafirma `at` a cada batimento
 * (`refreshLocalPresence`, 30 s, no loop de manutenção). Redis zerado → o próximo batimento reconstrói tudo. Instância
 * que morre sem dar `disconnect` deixa campos velhos: a leitura ignora `at` mais antigo que `PRESENCE_STALE_MS` e o
 * batimento de outra instância os apaga (`purgeStale`). Tolerância conhecida: um batimento em voo pode regravar um
 * campo logo depois do `removeSocket` — fantasma de no máximo `PRESENCE_STALE_MS`.
 *
 * Dedup por usuário, não por socket: um mesmo usuário com o evento aberto em várias abas gera vários sockets e só
 * "sai" quando o último deles some.
 */

export const PRESENCE_STALE_MS = 90_000;
const PRESENCE_TTL_SECONDS = 60 * 60;
const LAST_SEEN_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Subconjunto do `ioredis` usado aqui — permite testar com um fake em memória. */
export interface PresenceRedis {
  hset(key: string, field: string, value: string): Promise<unknown>;
  hdel(key: string, ...fields: string[]): Promise<unknown>;
  hgetall(key: string): Promise<Record<string, string>>;
  expire(key: string, seconds: number): Promise<unknown>;
}

interface PresenceRecord {
  name: string;
  avatar: string | null;
  at: number;
}

interface LocalSocketEntry {
  user: EventPresenceMember;
  eventIds: Set<string>;
}

export interface EventPresenceStoreDeps {
  redis: () => PresenceRedis;
  now?: () => number;
}

export const presenceKey = (eventId: string) => `presence:event:${eventId}`;
export const lastSeenKey = (eventId: string) => `lastseen:event:${eventId}`;
const socketField = (userId: string, socketId: string) => `${userId}:${socketId}`;

const parseRecord = (raw: string): PresenceRecord | null => {
  try {
    const value = JSON.parse(raw) as Partial<PresenceRecord>;
    if (typeof value?.name !== "string" || typeof value.at !== "number") return null;
    return { name: value.name, avatar: value.avatar ?? null, at: value.at };
  } catch {
    return null;
  }
};

export const createEventPresenceStore = ({ redis, now = Date.now }: EventPresenceStoreDeps) => {
  // socketId -> quem é e em quais eventos está (só os sockets DESTA instância).
  const local = new Map<string, LocalSocketEntry>();

  const writeSocket = async (eventId: string, user: EventPresenceMember, socketId: string, at: number) => {
    const client = redis();
    const record: PresenceRecord = { name: user.name, avatar: user.avatar, at };
    await Promise.all([
      client.hset(presenceKey(eventId), socketField(user.id, socketId), JSON.stringify(record)),
      client.hset(lastSeenKey(eventId), user.id, String(at)),
    ]);
  };

  const refreshTtl = async (eventId: string) => {
    const client = redis();
    await Promise.all([
      client.expire(presenceKey(eventId), PRESENCE_TTL_SECONDS),
      client.expire(lastSeenKey(eventId), LAST_SEEN_TTL_SECONDS),
    ]);
  };

  const addPresence = async (eventId: string, user: EventPresenceMember, socketId: string): Promise<void> => {
    const entry = local.get(socketId) ?? { user, eventIds: new Set<string>() };
    entry.eventIds.add(eventId);
    local.set(socketId, entry);

    await writeSocket(eventId, user, socketId, now());
    await refreshTtl(eventId);
  };

  /**
   * Remove um socket da presença. Sem `eventId`, remove de todos os eventos em que ele estava (uso no disconnect).
   * Retorna os eventIds cuja presença mudou — para o caller broadcastar só o necessário. O registro local é
   * atualizado ANTES do Redis: se o Redis falhar, o socket já não será reafirmado pelo batimento.
   */
  const removeSocket = async (socketId: string, eventId?: string): Promise<string[]> => {
    const entry = local.get(socketId);
    if (!entry) return [];

    const targets = eventId ? (entry.eventIds.has(eventId) ? [eventId] : []) : Array.from(entry.eventIds);
    for (const id of targets) entry.eventIds.delete(id);
    if (entry.eventIds.size === 0) local.delete(socketId);

    const at = now();
    const client = redis();
    await Promise.all(
      targets.flatMap((id) => [
        client.hdel(presenceKey(id), socketField(entry.user.id, socketId)),
        client.hset(lastSeenKey(id), entry.user.id, String(at)),
      ]),
    );
    return targets;
  };

  /** Quem está online agora (deduplicado por usuário). Campos velhos/ilegíveis são ignorados, não apagados aqui. */
  const getPresenceSnapshot = async (
    eventId: string,
  ): Promise<{ onlineCount: number; onlineMembers: EventPresenceMember[] }> => {
    const fields = await redis().hgetall(presenceKey(eventId));
    const minAt = now() - PRESENCE_STALE_MS;
    const byUser = new Map<string, EventPresenceMember>();

    for (const [field, raw] of Object.entries(fields)) {
      const record = parseRecord(raw);
      if (!record || record.at < minAt) continue;
      const userId = field.slice(0, field.indexOf(":"));
      if (!userId || byUser.has(userId)) continue;
      byUser.set(userId, { id: userId, name: record.name, avatar: record.avatar });
    }

    const onlineMembers = Array.from(byUser.values()).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    return { onlineCount: onlineMembers.length, onlineMembers };
  };

  /** ms da última vez que cada usuário foi visto no evento (online agora ≈ há ≤ 1 batimento). */
  const getLastSeenByUser = async (eventId: string): Promise<Record<string, number>> => {
    const raw = await redis().hgetall(lastSeenKey(eventId));
    const out: Record<string, number> = {};
    for (const [userId, value] of Object.entries(raw)) {
      const at = Number(value);
      if (Number.isFinite(at)) out[userId] = at;
    }
    return out;
  };

  /** Batimento: reafirma TODOS os sockets desta instância. Reconstrói a presença se o Redis tiver sido zerado. */
  const refreshLocalPresence = async (): Promise<number> => {
    const at = now();
    const eventIds = new Set<string>();
    let refreshed = 0;

    for (const [socketId, entry] of Array.from(local)) {
      for (const eventId of Array.from(entry.eventIds)) {
        // Reconfere antes de gravar: um `removeSocket` pode ter acontecido durante o loop.
        if (!local.get(socketId)?.eventIds.has(eventId)) continue;
        await writeSocket(eventId, entry.user, socketId, at);
        eventIds.add(eventId);
        refreshed += 1;
      }
    }
    for (const eventId of eventIds) await refreshTtl(eventId);
    return refreshed;
  };

  /** Apaga os campos de presença vencidos (instância que caiu sem `disconnect`). `true` = algo mudou. */
  const purgeStale = async (eventId: string): Promise<boolean> => {
    const client = redis();
    const fields = await client.hgetall(presenceKey(eventId));
    const minAt = now() - PRESENCE_STALE_MS;
    const stale = Object.entries(fields)
      .filter(([, raw]) => {
        const record = parseRecord(raw);
        return !record || record.at < minAt;
      })
      .map(([field]) => field);

    if (stale.length === 0) return false;
    await client.hdel(presenceKey(eventId), ...stale);
    return true;
  };

  /** Eventos com algum socket desta instância — o batimento só varre esses. */
  const getLocalEventIds = (): string[] => {
    const ids = new Set<string>();
    for (const entry of local.values()) for (const id of entry.eventIds) ids.add(id);
    return Array.from(ids);
  };

  return { addPresence, removeSocket, getPresenceSnapshot, getLastSeenByUser, refreshLocalPresence, purgeStale, getLocalEventIds };
};

export type EventPresenceStore = ReturnType<typeof createEventPresenceStore>;
