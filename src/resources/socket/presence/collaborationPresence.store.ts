import { CollaborationEntry } from "@app-types/features/event/eventCollaborationPresence.types";

/**
 * Presença efêmera de colaboração — mesmo padrão de eventPresence.store.ts
 * (Map em memória local do processo, snapshot completo a cada mudança). Uma
 * entrada por (domain, objectId, socket): várias pessoas podem estar no mesmo
 * objeto ao mesmo tempo (a presença de página usa objectId "page" pra todos), e
 * um `start` repetido do mesmo socket pro mesmo objeto só substitui o anterior.
 *
 * Índice reverso por socketId (não por userId) — um usuário só edita um
 * objeto por aba, mas pode ter várias abas abertas; cada socket precisa
 * limpar só as entradas que ele mesmo criou na desconexão, sem derrubar a
 * edição de outra aba do mesmo usuário.
 */
interface StoredEntry extends CollaborationEntry {
  socketId: string;
}

// eventId -> domain -> "objectId::socketId" -> StoredEntry
const entriesByEvent = new Map<string, Map<string, Map<string, StoredEntry>>>();
// socketId -> Set<"eventId::domain::objectId"> — pra limpar tudo no disconnect.
const objectsBySocket = new Map<string, Set<string>>();

const entryKey = (objectId: string, socketId: string) => `${objectId}::${socketId}`;

const socketKey = (eventId: string, domain: string, objectId: string) =>
  `${eventId}::${domain}::${objectId}`;

export const startEntry = (
  eventId: string,
  domain: string,
  entry: CollaborationEntry,
  socketId: string,
): void => {
  let domains = entriesByEvent.get(eventId);
  if (!domains) {
    domains = new Map();
    entriesByEvent.set(eventId, domains);
  }
  let objects = domains.get(domain);
  if (!objects) {
    objects = new Map();
    domains.set(domain, objects);
  }
  objects.set(entryKey(entry.objectId, socketId), { ...entry, socketId });

  let keys = objectsBySocket.get(socketId);
  if (!keys) {
    keys = new Set();
    objectsBySocket.set(socketId, keys);
  }
  keys.add(socketKey(eventId, domain, entry.objectId));
};

/** Só remove se o próprio socket que iniciou pedir o stop. Retorna se algo mudou. */
export const stopEntry = (
  eventId: string,
  domain: string,
  objectId: string,
  socketId: string,
): boolean => {
  const objects = entriesByEvent.get(eventId)?.get(domain);
  const entry = objects?.get(entryKey(objectId, socketId));
  if (!entry) return false;

  objects!.delete(entryKey(objectId, socketId));
  if (objects!.size === 0) entriesByEvent.get(eventId)?.delete(domain);
  if (entriesByEvent.get(eventId)?.size === 0) entriesByEvent.delete(eventId);
  objectsBySocket.get(socketId)?.delete(socketKey(eventId, domain, objectId));

  return true;
};

/**
 * Limpeza no disconnect — sem `eventId`/`domain`/`objectId` explícitos, só o
 * socketId. Retorna os pares (eventId, domain) cuja presença mudou, pra o
 * caller broadcastar só o necessário.
 */
export const removeSocket = (socketId: string): Array<{ eventId: string; domain: string }> => {
  const keys = objectsBySocket.get(socketId);
  if (!keys) return [];

  const affected = new Map<string, { eventId: string; domain: string }>();
  for (const key of keys) {
    const [eventId, domain, objectId] = key.split("::");
    const objects = entriesByEvent.get(eventId)?.get(domain);
    const entry = objects?.get(entryKey(objectId, socketId));
    if (!entry) continue;

    objects!.delete(entryKey(objectId, socketId));
    if (objects!.size === 0) entriesByEvent.get(eventId)?.delete(domain);
    if (entriesByEvent.get(eventId)?.size === 0) entriesByEvent.delete(eventId);
    affected.set(`${eventId}::${domain}`, { eventId, domain });
  }

  objectsBySocket.delete(socketId);
  return Array.from(affected.values());
};

export const getSnapshot = (eventId: string, domain: string): CollaborationEntry[] => {
  const objects = entriesByEvent.get(eventId)?.get(domain);
  if (!objects) return [];
  return Array.from(objects.values()).map(({ socketId: _socketId, ...entry }) => entry);
};
