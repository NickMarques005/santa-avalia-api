import { describe, expect, it } from "vitest";
import { CreateReportTemplateDto, ListReportTemplatesQueryDto, UpdateReportTemplateDto } from "./report-template.dto";
import { assertReportTemplateConfig } from "../helpers/assertReportTemplateConfig.helper";

const base = { title: "Resumo executivo", reportType: "event", format: "pdf" };

describe("CreateReportTemplateDto", () => {
  it("aceita o mínimo (título + tipo + formato) e preserva blocks ausente x []", () => {
    const minimal = CreateReportTemplateDto.parse(base);
    expect(minimal.blocks).toBeUndefined();
    expect(CreateReportTemplateDto.parse({ ...base, blocks: [] }).blocks).toEqual([]);
  });

  it("recusa tipo/formato inválidos, título vazio e cor fora do padrão", () => {
    expect(CreateReportTemplateDto.safeParse({ ...base, reportType: "nope" }).success).toBe(false);
    expect(CreateReportTemplateDto.safeParse({ ...base, format: "odt" }).success).toBe(false);
    expect(CreateReportTemplateDto.safeParse({ ...base, title: "   " }).success).toBe(false);
    expect(CreateReportTemplateDto.safeParse({ ...base, appearance: { primaryColor: "azul" } }).success).toBe(false);
  });
});

describe("UpdateReportTemplateDto", () => {
  it("exige ao menos um campo e deixa tipo/formato opcionais", () => {
    expect(UpdateReportTemplateDto.safeParse({}).success).toBe(false);
    expect(UpdateReportTemplateDto.safeParse({ title: "Novo" }).success).toBe(true);
  });
});

describe("ListReportTemplatesQueryDto", () => {
  it("só aceita os sorts canônicos de template", () => {
    expect(ListReportTemplatesQueryDto.safeParse({ sort: "mostUsed" }).success).toBe(true);
    expect(ListReportTemplatesQueryDto.safeParse({ sort: "date_desc" }).success).toBe(false);
  });
});

describe("assertReportTemplateConfig", () => {
  it("aceita peças do catálogo do tipo e rejeita as de outro tipo", () => {
    expect(() => assertReportTemplateConfig({ reportType: "event", blocks: ["project_ranking"] })).not.toThrow();
    expect(() => assertReportTemplateConfig({ reportType: "evaluation", blocks: ["project_ranking"] })).toThrow(/catálogo/);
  });

  it("agrupar só em evento/comparativo", () => {
    expect(() => assertReportTemplateConfig({ reportType: "comparative", groupBy: "discipline" })).not.toThrow();
    expect(() => assertReportTemplateConfig({ reportType: "project", groupBy: "discipline" })).toThrow(/Agrupamento/);
  });

  it("parâmetro só existe onde o catálogo declara e respeita min/max", () => {
    expect(() => assertReportTemplateConfig({ reportType: "comparative", blockParams: { top_n_highlight: 5 } })).not.toThrow();
    expect(() => assertReportTemplateConfig({ reportType: "comparative", blockParams: { top_n_highlight: 99 } })).toThrow(/entre/);
    expect(() => assertReportTemplateConfig({ reportType: "event", blockParams: { top_n_highlight: 5 } })).toThrow(/não se aplica/);
  });
});
