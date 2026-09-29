/**
 * Contrato do evento de socket `presence:update` (servidor → cliente),
 * emitido pra room `event:{id}` sempre que a lista de quem está com o
 * evento aberto muda. Sempre snapshot completo (não delta) — o cliente
 * substitui o estado local inteiro a cada payload.
 */
export interface EventPresenceMember {
  id: string;
  name: string;
  avatar: string | null;
}

export interface EventPresenceUpdatePayload {
  eventId: string;
  onlineCount: number;
  onlineMembers: EventPresenceMember[];
}
