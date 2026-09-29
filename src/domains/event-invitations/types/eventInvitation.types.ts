export type EventInvitationType = "entry_request" | "entry_invite";

/**
 * Sem campo status — a existência do registro é o estado "pending". Deletado
 * ao ser resolvido (aceito/recusado/cancelado) ou expirado.
 */
export interface EventInvitation {
  id: string;
  eventId: string;
  type: EventInvitationType;
  /** entry_request: usuário que quer entrar | entry_invite: organizador que convida */
  requesterId: string;
  /** entry_request: ausente — qualquer organizador atual pode responder | entry_invite: usuário convidado */
  targetId?: string | null;
  createdAt: string;
  expiresAt: string;
}
