/**
 * Regra de "Eventos em destaque" (página Eventos disponíveis).
 *
 * Um evento publicado e visível entra no destaque quando:
 *  - está fixado manualmente (`isFeatured`, só admin), OU
 *  - está em andamento, OU
 *  - está agendado com início (efetivo) dentro dos próximos FEATURED_UPCOMING_DAYS dias, OU
 *  - terminou (encerrado/concluído) há no máximo FEATURED_RECENTLY_ENDED_DAYS dias.
 *
 * Ordem: fixados primeiro; depois em andamento (quem termina antes primeiro), agendados (quem começa antes primeiro)
 * e encerrados recentes (o mais recente primeiro).
 */

export const FEATURED_UPCOMING_DAYS = 30;
export const FEATURED_RECENTLY_ENDED_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export const buildFeaturedFilter = (now: Date): Record<string, unknown> => {
  const upcomingLimit = new Date(now.getTime() + FEATURED_UPCOMING_DAYS * DAY_MS);
  const endedSince = new Date(now.getTime() - FEATURED_RECENTLY_ENDED_DAYS * DAY_MS);

  return {
    isPublished: true,
    "settings.visibility": { $in: ["public", "internal"] },
    status: { $in: ["upcoming", "in_progress", "closed", "completed"] },
    $or: [
      { isFeatured: true },
      { status: "in_progress" },
      { status: "upcoming", effectiveStartAt: { $gte: now, $lte: upcomingLimit } },
      {
        status: { $in: ["closed", "completed"] },
        $or: [
          { actualEndAt: { $gte: endedSince } },
          { actualEndAt: null, effectiveEndAt: { $gte: endedSince } },
        ],
      },
    ],
  };
};

interface FeaturedSortable {
  isFeatured?: boolean;
  status?: string | null;
  effectiveStartAt?: Date | null;
  effectiveEndAt?: Date | null;
  actualEndAt?: Date | null;
}

const PHASE_ORDER: Record<string, number> = { in_progress: 0, upcoming: 1, closed: 2, completed: 2 };

const time = (d?: Date | null): number | null => (d ? new Date(d).getTime() : null);

/** Chave de ordenação dentro da fase: menor vem primeiro. Datas ausentes vão para o fim. */
const phaseTime = (e: FeaturedSortable): number => {
  const fallback = Number.MAX_SAFE_INTEGER;
  if (e.status === "in_progress") return time(e.effectiveEndAt) ?? fallback;
  if (e.status === "upcoming") return time(e.effectiveStartAt) ?? fallback;
  // Encerrados: o mais recente primeiro.
  const ended = time(e.actualEndAt) ?? time(e.effectiveEndAt);
  return ended === null ? fallback : -ended;
};

export const compareFeatured = (a: FeaturedSortable, b: FeaturedSortable): number => {
  const pinned = Number(!!b.isFeatured) - Number(!!a.isFeatured);
  if (pinned !== 0) return pinned;
  const phase = (PHASE_ORDER[a.status ?? ""] ?? 9) - (PHASE_ORDER[b.status ?? ""] ?? 9);
  if (phase !== 0) return phase;
  return phaseTime(a) - phaseTime(b);
};
