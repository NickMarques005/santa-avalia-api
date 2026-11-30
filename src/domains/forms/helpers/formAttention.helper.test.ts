import { describe, expect, it } from "vitest";
import { getFormAttentionReasons } from "./formAttention.helper";

const codes = (form: Parameters<typeof getFormAttentionReasons>[0]) =>
  getFormAttentionReasons(form).map((r) => r.code);
const linked = [{ id: "p1" }] as never;

describe("getFormAttentionReasons", () => {
  it("publicado sem seção", () => {
    expect(codes({ status: "published", sectionsCount: 0, projects: linked })).toEqual(["no-sections"]);
  });

  it("rascunho sem projeto", () => {
    expect(codes({ status: "draft", sectionsCount: 2, projects: [] })).toEqual(["no-project"]);
  });

  it("sem pendência: publicado com seção, rascunho vinculado, arquivado/encerrado sem projeto", () => {
    expect(codes({ status: "published", sectionsCount: 1, projects: [] })).toEqual([]);
    expect(codes({ status: "draft", sectionsCount: 0, projects: linked })).toEqual([]);
    expect(codes({ status: "archived", sectionsCount: 1, projects: [] })).toEqual([]);
    expect(codes({ status: "closed", sectionsCount: 1, projects: [] })).toEqual([]);
  });
});
