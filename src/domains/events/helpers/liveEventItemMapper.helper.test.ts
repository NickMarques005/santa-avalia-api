import { describe, expect, it } from "vitest";
import { mapToLiveEventCompactItem } from "./liveEventItemMapper.helper";

describe("mapToLiveEventCompactItem", () => {
  const doc = {
    _id: { toString: () => "abc123" },
    slug: "feira-2026",
    name: "Feira 2026",
    description: "Projetos do ensino médio",
    image: { url: "https://img/x.jpg", imageId: "x" },
    memberIds: ["a", "b", "c"],
    effectiveEndAt: new Date("2026-11-01T12:00:00.000Z"),
    extendedEndAt: new Date("2026-11-02T12:00:00.000Z"),
  };

  it("monta o item enxuto com contagem de membros e presença", () => {
    expect(mapToLiveEventCompactItem(doc, 2)).toEqual({
      id: "abc123",
      slug: "feira-2026",
      name: "Feira 2026",
      status: "in_progress",
      description: "Projetos do ensino médio",
      imageUrl: "https://img/x.jpg",
      endsAt: "2026-11-02T12:00:00.000Z",
      memberCount: 3,
      activeCount: 2,
    });
  });

  it("sem presença omite activeCount; descrição vazia e sem imagem viram null", () => {
    const item = mapToLiveEventCompactItem({ ...doc, description: "", image: null }, undefined);
    expect(item).not.toHaveProperty("activeCount");
    expect(item.description).toBeNull();
    expect(item.imageUrl).toBeNull();
  });

  it("sem fim definido, endsAt é null", () => {
    expect(mapToLiveEventCompactItem({ ...doc, effectiveEndAt: null, extendedEndAt: null }).endsAt).toBeNull();
  });

  it("presença 0 continua sendo informada (0 ≠ indisponível)", () => {
    expect(mapToLiveEventCompactItem(doc, 0).activeCount).toBe(0);
  });
});
