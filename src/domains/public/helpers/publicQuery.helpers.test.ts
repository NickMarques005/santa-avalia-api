import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { buildPublicEventSort } from "./publicEventSort.helper";
import {
  PUBLIC_PROJECT_BASE_FILTER,
  buildPublicProjectFilter,
  mapPublicProjectSort,
} from "./publicProjectQuery.helper";

const OID = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, "0"));

describe("buildPublicEventSort", () => {
  it("eventDate: em andamento → próximos → encerrados, com desempate por _id", () => {
    const spec = buildPublicEventSort("eventDate");
    expect(spec.sort).toEqual({ __bucket: 1, __key: 1, _id: 1 });
    expect(spec.useCollation).toBe(false);

    const bucket = JSON.stringify(spec.addFields?.__bucket);
    // ordem das ramificações = ordem de exibição
    expect(bucket.indexOf("in_progress")).toBeLessThan(bucket.indexOf("upcoming"));
    expect(bucket.indexOf("upcoming")).toBeLessThan(bucket.indexOf("completed"));
  });

  it("datas puras ordenam por início, sempre com _id para paginação estável", () => {
    expect(buildPublicEventSort("dateAsc").sort).toEqual({ effectiveStartAt: 1, _id: 1 });
    expect(buildPublicEventSort("dateDesc").sort).toEqual({ effectiveStartAt: -1, _id: -1 });
  });

  it("só a ordenação por nome (e members, que desempata por nome) usa collation", () => {
    expect(buildPublicEventSort("nameAsc").useCollation).toBe(true);
    expect(buildPublicEventSort("nameDesc").useCollation).toBe(true);
    expect(buildPublicEventSort("members").useCollation).toBe(true);
    expect(buildPublicEventSort("dateAsc").useCollation).toBe(false);
  });

  it("members ordena pelo total de membros calculado no banco", () => {
    const spec = buildPublicEventSort("members");
    expect(spec.sort).toEqual({ __memberCount: -1, name: 1, _id: 1 });
    expect(spec.addFields).toHaveProperty("__memberCount");
  });
});

describe("buildPublicProjectFilter", () => {
  const eventIds = [OID(1), OID(2)];

  it("sempre exige projeto publicado, não apagado/arquivado e com slug, dentro dos eventos elegíveis", () => {
    const filter = buildPublicProjectFilter({ eventIds });
    expect(filter).toMatchObject(PUBLIC_PROJECT_BASE_FILTER);
    expect(filter.isPublished).toBe(true);
    expect(filter.slug).toEqual({ $type: "string" });
    expect(filter.eventId).toEqual({ $in: eventIds });
    expect(filter.$or).toBeUndefined();
  });

  it("busca: nome, descrição e, se houver, projetos dos eventos cujo nome casou", () => {
    const filter = buildPublicProjectFilter({
      eventIds,
      search: "Ciência",
      searchEventIds: [OID(2)],
    });
    const or = filter.$or as Record<string, unknown>[];
    expect(or).toHaveLength(3);
    expect(or[0]).toHaveProperty("name.$options", "i");
    expect(or[1]).toHaveProperty("description.$options", "i");
    expect(or[2]).toEqual({ eventId: { $in: [OID(2)] } });
  });

  it("filtro por disciplina casa projetos que têm o id em disciplineIds", () => {
    expect(buildPublicProjectFilter({ eventIds }).disciplineIds).toBeUndefined();
    expect(buildPublicProjectFilter({ eventIds, disciplineId: OID(7) }).disciplineIds).toEqual(OID(7));
  });

  it("busca sem evento casado não acrescenta a ramificação do evento", () => {
    const filter = buildPublicProjectFilter({ eventIds, search: "horta" });
    expect(filter.$or as unknown[]).toHaveLength(2);
  });

  it("o termo é tratado como texto, nunca como regex", () => {
    const filter = buildPublicProjectFilter({ eventIds, search: ".*" });
    const nameOp = (filter.$or as { name: { $regex: string } }[])[0].name;
    expect(new RegExp(nameOp.$regex, "i").test("qualquer coisa")).toBe(false);
  });
});

describe("mapPublicProjectSort", () => {
  it("padrão e fallback: mais recente primeiro", () => {
    expect(mapPublicProjectSort("dateDesc").sort).toEqual({ createdAt: -1, _id: -1 });
  });

  it("nota ordena por totalGrade (o service só libera para evento com resultados publicados)", () => {
    expect(mapPublicProjectSort("gradeDesc")).toEqual({ sort: { totalGrade: -1, name: 1, _id: 1 }, useCollation: true });
    expect(mapPublicProjectSort("gradeAsc")).toEqual({ sort: { totalGrade: 1, name: 1, _id: 1 }, useCollation: true });
  });

  it("nome usa collation; datas não", () => {
    expect(mapPublicProjectSort("nameAsc")).toEqual({ sort: { name: 1, _id: 1 }, useCollation: true });
    expect(mapPublicProjectSort("dateAsc").useCollation).toBe(false);
  });
});
