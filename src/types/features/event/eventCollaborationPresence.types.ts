/**
 * Contrato dos eventos de socket `collab:*` — sinal efêmero (nunca persistido)
 * de "quem está mexendo em quê agora", genérico por domínio (`sessions`,
 * `resources`, `members`, `settings`...). Reaproveita a room `event:{id}` já
 * assinada via subscribeEvent/unsubscribeEvent (sem sala própria).
 *
 * `collab:presence` é sempre snapshot completo (não delta) — mesmo padrão de
 * `presence:update` (ver event.presence.types.ts).
 */
export interface CollaborationActor {
  id: string;
  name: string;
  avatar?: string | null;
}

export interface CollaborationEntry {
  actor: CollaborationActor;
  domain: string;
  targetType: string;
  objectId: string;
  field?: string;
}

/** Cliente → servidor. */
export interface CollaborationAnnouncePayload {
  eventId: string;
  domain: string;
  targetType: string;
  objectId: string;
  field?: string;
}

/** Cliente → servidor. */
export interface CollaborationStopPayload {
  eventId: string;
  domain: string;
  objectId: string;
}

/** Servidor → cliente. */
export interface CollaborationPresencePayload {
  eventId: string;
  domain: string;
  entries: CollaborationEntry[];
}
