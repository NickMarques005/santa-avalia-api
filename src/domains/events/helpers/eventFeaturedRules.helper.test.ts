import { describe, expect, it } from "vitest";
import {
  buildFeaturedFilter,
  compareFeatured,
  FEATURED_RECENTLY_ENDED_DAYS,
  FEATURED_UPCOMING_DAYS,
} from "./eventFeaturedRules.helper";

const NOW = new Date("2026-10-22T12:00:00.000Z");
const day = (n: number) => new Date(NOW.getTime() + n * 24 * 60 * 60 * 1000);

describe("buildFeaturedFilter", () => {
  it("usa as janelas de início próximo e de encerramento recente", () => {
    const filter = buildFeaturedFilter(NOW) as any;
    const [pinned, live, upcoming, ended] = filter.$or;

    expect(pinned).toEqual({ isFeatured: true });
    expect(live).toEqual({ status: "in_progress" });
    expect(upcoming.effectiveStartAt).toEqual({ $gte: NOW, $lte: day(FEATURED_UPCOMING_DAYS) });
    expect(ended.$or[0].actualEndAt).toEqual({ $gte: day(-FEATURED_RECENTLY_ENDED_DAYS) });
    expect(ended.$or[1]).toEqual({ actualEndAt: null, effectiveEndAt: { $gte: day(-FEATURED_RECENTLY_ENDED_DAYS) } });
  });

  it("mantém publicado + visibilidade pública/interna", () => {
    const filter = buildFeaturedFilter(NOW) as any;
    expect(filter.isPublished).toBe(true);
    expect(filter["settings.visibility"]).toEqual({ $in: ["public", "internal"] });
  });
});

describe("compareFeatured", () => {
  it("fixados primeiro, depois em andamento, agendados e encerrados", () => {
    const events = [
      { id: "closed-old", status: "closed", actualEndAt: day(-5) },
      { id: "upcoming-far", status: "upcoming", effectiveStartAt: day(20) },
      { id: "pinned-closed", status: "closed", isFeatured: true, actualEndAt: day(-100) },
      { id: "live", status: "in_progress", effectiveEndAt: day(2) },
      { id: "closed-new", status: "completed", actualEndAt: day(-1) },
      { id: "upcoming-near", status: "upcoming", effectiveStartAt: day(3) },
    ];

    expect(events.sort(compareFeatured).map((e) => e.id)).toEqual([
      "pinned-closed",
      "live",
      "upcoming-near",
      "upcoming-far",
      "closed-new",
      "closed-old",
    ]);
  });

  it("encerrado sem actualEndAt usa effectiveEndAt; sem nenhuma data vai por último", () => {
    const events = [
      { id: "no-date", status: "closed" },
      { id: "fallback", status: "closed", effectiveEndAt: day(-2) },
    ];
    expect(events.sort(compareFeatured).map((e) => e.id)).toEqual(["fallback", "no-date"]);
  });
});
