/** GET /home/summary — topo do Home do usuário logado. */
export interface HomeCurrentEvent {
  id: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  startAt: string | null;
  /** Fim vigente (já com prorrogação). */
  endsAt: string | null;
  locationLabel: string | null;
  /** Minhas avaliações ainda por fazer neste evento. */
  pendingEvaluations: number;
}

/*
 * Cada card resolve uma cascata no back (o primeiro degrau com algo para mostrar vence) e o front só mapeia
 * `kind` → título/ícone/rótulo. `detail` é o nome que acompanha (próximo evento, último encerrado...).
 */
export type HomeEventsCardKind = "upcoming" | "live" | "drafts" | "participating";
export type HomeClosedCardKind = "semester" | "year" | "all";
export type HomeEvaluationsCardKind = "pending" | "scheduled" | "forms" | "clear";

export interface HomeStatCard<K extends string> {
  kind: K;
  count: number;
  detail: string | null;
}

export interface HomeSummary {
  stats: {
    /** Agendados → em andamento → rascunhos que organizo → total de que participo. */
    events: HomeStatCard<HomeEventsCardKind>;
    /** Encerrados neste semestre → neste ano → desde o início. */
    closedEvents: HomeStatCard<HomeClosedCardKind>;
    /** Minhas pendentes (inclui atrasadas) → agendadas → meus formulários → tudo em dia. */
    evaluations: HomeStatCard<HomeEvaluationsCardKind>;
    /** Minhas enviadas — total geral. */
    completedEvaluations: number;
  };
  currentEvents: HomeCurrentEvent[];
}
