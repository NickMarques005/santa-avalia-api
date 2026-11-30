/**
 * Shape de API das sessões do evento. `assignedProjectIds` não existe como campo persistido/retornado
 * (granularidade real é por FormAssignment) — a lista de projetos de uma
 * sessão é sempre derivada no frontend a partir da designação.
 */
export interface EventSession {
  id: string;
  eventId: string;
  slotId: string;
  date: string;
  startsAt: string;
  endsAt: string;
  timezone?: string | null;
  title?: string | null;
  description?: string | null;
  location?: string | null;
  isVirtual?: boolean | null;
  orphaned: boolean;
  /**
   * Derivado de `startsAt/endsAt` × agora a cada leitura (nunca persistido, sem job de transição) — ver
   * `getEventSessionStatus`. Mesmos valores do filtro `status` da listagem.
   */
  status: "upcoming" | "ongoing" | "ended";
  createdAt: string;
  updatedAt?: string;
}

export interface ProjectSessionAssignment {
  id: string;
  eventId: string;
  formAssignmentId: string;
  eventSessionId: string;
  createdAt: string;
}
