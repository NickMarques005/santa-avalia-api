// Tipagem do estado de leitura multi-usuário de atividades (padrão watermark).
// Espelha exatamente o contrato já desenhado no frontend
// (`src/features/activities/types/activity-last-seen.types.ts` / `useActivityLastSeen.ts`).

export type ActivityLastSeenScope = "global" | "event";

export interface ActivityLastSeen {
  id: string;
  userId: string;
  scope: ActivityLastSeenScope;
  eventId?: string;
  /** Watermark ISO — tudo criado até aqui conta como lido. Nunca retrocede. */
  lastSeenAt: string;
  lastSeenActivityId?: string;
  /** Exceções pontuais — atividades marcadas como não lidas de novo, mesmo antes do watermark. */
  unmarkedActivityIds: string[];
  /** Exceções pontuais — atividades marcadas como lidas individualmente, mesmo depois do watermark. */
  readActivityIds: string[];
}
