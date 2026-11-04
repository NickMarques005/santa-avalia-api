/** Disciplina em que a pessoa consta como responsável acadêmica, agrupada por nome (uma por nome, com nº de eventos). */
export interface ProfileDisciplineItem {
  name: string;
  eventCount: number;
}

export interface ProfileMilestoneEvent {
  id: string;
  slug: string;
  name: string;
}

/**
 * Marco público da participação — só fatos seguros de mostrar (entrada em evento publicado e avaliações
 * concluídas, em contagem), nunca ação de gestão nem nome de projeto.
 * - `joined`: entrou no evento (`role` = papel atual).
 * - `evaluated`: concluiu `count` avaliações (a data é a da mais recente).
 */
export interface ProfileMilestoneItem {
  id: string;
  type: "joined" | "evaluated";
  /** ISO-8601 UTC. */
  at: string;
  event: ProfileMilestoneEvent;
  role?: "organizer" | "member";
  count?: number;
}
