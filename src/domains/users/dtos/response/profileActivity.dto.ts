import { PublicEventStatus } from "@domains/public/helpers/publicVisibility.helper";

export interface ResponseProfileStatsDto {
  events: {
    total: number;
    /** Só os em andamento (`in_progress`). */
    ongoing: number;
    /** Encerrados + concluídos. */
    finished: number;
    /** Eventos em que a pessoa é organizadora. */
    organized: number;
  };
  evaluations: {
    /** Designadas (não descartadas, de qualquer status) — base do "x% das designadas". */
    assigned: number;
    completed: number;
    /** Projetos distintos avaliados. */
    projects: number;
    /** Eventos distintos com avaliação concluída. */
    events: number;
    /** Média das notas atribuídas (0–10). Só o dono vê; para os demais é `null`. */
    averageScore: number | null;
  };
  /** Relatórios salvos — só o dono vê; para os demais é `null`. */
  reports: { saved: number } | null;
  /** `true` = números completos (dono); `false` = só o que o visitante pode ver. */
  isOwner: boolean;
}

export interface ProfileEventItem {
  id: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  /** Status público; `cancelled` só aparece para o dono (cancelados não são públicos). */
  status: PublicEventStatus | "cancelled";
  /** ISO-8601 UTC. */
  startDate: string | null;
  endDate: string | null;
  locationName: string | null;
  memberCount: number;
  roleInEvent: "organizer" | "member";
  /** ISO-8601 UTC; `null` em vínculos antigos sem auditoria. */
  joinedAt: string | null;
  /** Projetos do evento (0 quando o evento esconde projetos do visitante). */
  projectCount: number;
  /** Progresso da PESSOA no evento (avaliações); `null` se ela não tem avaliações nele. */
  evaluation: ProfileEventEvaluation | null;
  /** Só para o dono (para marcar eventos privados/internos). */
  visibility?: string | null;
}

export interface ProfileEventEvaluation {
  assigned: number;
  completed: number;
  /** Média das notas da pessoa neste evento (0–10). Só o dono vê. */
  averageScore: number | null;
}
