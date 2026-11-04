import { describe, expect, it } from "vitest";
import { getAnswerValidationError, isEmptyAnswer, makeOtherValue, toOptionId } from "./answerValidation.helper";

const q = (questionType: string, extra: Record<string, unknown> = {}) => ({ questionType, ...extra });

describe("isEmptyAnswer", () => {
  it("vazio, lista vazia e grid sem linha respondida", () => {
    expect([undefined, null, "", [], { 0: [] }, { 0: "" }].every(isEmptyAnswer)).toBe(true);
  });

  it("zero, false e respostas reais não são vazias", () => {
    expect([0, false, "a", ["x"], { 0: "0-1" }].some(isEmptyAnswer)).toBe(false);
  });

  it("objeto sem chaves é vazio", () => {
    expect(isEmptyAnswer({})).toBe(true);
  });
});

describe("getAnswerValidationError", () => {
  it("resposta vazia nunca é validada", () => {
    expect(getAnswerValidationError(q("number", { min: 5 }), undefined)).toBeNull();
    expect(getAnswerValidationError(q("checkboxes", { validation: { minSelections: 2 } }), [])).toBeNull();
  });

  describe("texto", () => {
    it("comprimento mínimo/máximo (com mensagem personalizada)", () => {
      const min = q("short_text", { validation: { category: "length", lengthOperator: "min_chars", lengthValue: 3 } });
      expect(getAnswerValidationError(min, "ab")).toMatch(/no mínimo 3 caracteres/);
      expect(getAnswerValidationError(min, "abc")).toBeNull();

      const max = q("long_text", {
        validation: { category: "length", lengthOperator: "max_chars", lengthValue: 2, message: "Muito longo" },
      });
      expect(getAnswerValidationError(max, "abc")).toBe("Muito longo");
    });

    it("contém / não contém / URL", () => {
      const contains = q("short_text", { validation: { category: "text", textOperator: "contains", textValue: "SP" } });
      expect(getAnswerValidationError(contains, "Rio")).toMatch(/deve conter "SP"/);
      expect(getAnswerValidationError(contains, "SP-1")).toBeNull();

      const url = q("short_text", { validation: { category: "text", textOperator: "is_url" } });
      expect(getAnswerValidationError(url, "isso nao")).toMatch(/URL válida/);
      expect(getAnswerValidationError(url, "https://exemplo.com")).toBeNull();
    });

    it("regex: matches é de correspondência total, inclusive com alternância", () => {
      const matches = q("short_text", { validation: { category: "regex", regexOperator: "matches", regexPattern: "a|b" } });
      expect(getAnswerValidationError(matches, "a")).toBeNull();
      expect(getAnswerValidationError(matches, "ab")).not.toBeNull();
    });

    it("regex inválida (erro do autor) não bloqueia quem responde", () => {
      const broken = q("short_text", { validation: { category: "regex", regexOperator: "matches", regexPattern: "(" } });
      expect(getAnswerValidationError(broken, "qualquer")).toBeNull();
    });
  });

  it("email: formato e customRegex", () => {
    expect(getAnswerValidationError(q("email"), "sem-arroba")).toMatch(/e-mail válido/);
    expect(getAnswerValidationError(q("email"), "a@b.com")).toBeNull();
    const custom = q("email", { validation: { customRegex: ".+@escola\\.edu\\.br" } });
    expect(getAnswerValidationError(custom, "a@gmail.com")).toMatch(/formato esperado/);
    expect(getAnswerValidationError(custom, "a@escola.edu.br")).toBeNull();
  });

  it("number: min/max da questão e da validação (zero é resposta válida)", () => {
    const question = q("number", { min: 0, max: 10 });
    expect(getAnswerValidationError(question, 0)).toBeNull();
    expect(getAnswerValidationError(question, -1)).toMatch(/mínimo 0/);
    expect(getAnswerValidationError(question, 11)).toMatch(/máximo 10/);
    expect(getAnswerValidationError(q("number", { validation: { max: 5 } }), 6)).toMatch(/máximo 5/);
    expect(getAnswerValidationError(question, Number.NaN)).toMatch(/número válido/);
  });

  it("date e time: limites inclusivos", () => {
    const date = q("date", { validation: { minDate: "2026-10-10", maxDate: "2026-10-20" } });
    expect(getAnswerValidationError(date, "2026-10-09")).toMatch(/a partir de 10\/10\/2026/);
    expect(getAnswerValidationError(date, "2026-10-10")).toBeNull();
    expect(getAnswerValidationError(date, "2026-10-20T23:00:00.000Z")).toBeNull();
    expect(getAnswerValidationError(date, "2026-10-21")).toMatch(/até 20\/10\/2026/);

    const time = q("time", { validation: { minTime: "08:00", maxTime: "18:00" } });
    expect(getAnswerValidationError(time, "07:59")).toMatch(/a partir de 08:00/);
    expect(getAnswerValidationError(time, "18:00")).toBeNull();
    expect(getAnswerValidationError(time, "18:01")).toMatch(/até 18:00/);
  });

  describe("opções", () => {
    const options = [{ id: "a" }, { id: "b" }, { id: "c" }];

    it("opção precisa existir", () => {
      expect(getAnswerValidationError(q("multiple_choice", { options }), "z")).toMatch(/não existe mais/);
      expect(getAnswerValidationError(q("dropdown", { options }), "b")).toBeNull();
      expect(getAnswerValidationError(q("dropdown", { options, optionsConfig: { allowOther: true } }), "texto livre")).toMatch(
        /não existe mais/,
      );
    });

    it('"Outro": só com allowOther e com texto de até 200 caracteres', () => {
      const withOther = { options, optionsConfig: { allowOther: true } };
      expect(getAnswerValidationError(q("dropdown", withOther), makeOtherValue("minha opção"))).toBeNull();
      expect(getAnswerValidationError(q("dropdown", withOther), makeOtherValue("  "))).toMatch(/Descreva/);
      expect(getAnswerValidationError(q("dropdown", withOther), makeOtherValue("x".repeat(201)))).toMatch(/no máximo 200/);
      expect(getAnswerValidationError(q("dropdown", { options }), makeOtherValue("x"))).toMatch(/não existe mais/);
      expect(getAnswerValidationError(q("checkboxes", withOther), ["a", makeOtherValue("y")])).toBeNull();
      expect(getAnswerValidationError(q("checkboxes", withOther), ["a", makeOtherValue("")])).toMatch(/Descreva/);
      expect(getAnswerValidationError(q("checkboxes", withOther), [makeOtherValue("1"), makeOtherValue("2")])).toMatch(/inválido/);
    });

    it('"Outro" vira o id reservado para casar com as opções e o texto nunca é o id', () => {
      expect(toOptionId(makeOtherValue("a"))).toBe("__other__");
      expect(toOptionId("a")).toBe("a");
      expect(toOptionId(makeOtherValue("a"))).toBe(toOptionId(makeOtherValue("b")));
    });

    it("checkboxes: min/max de seleções", () => {
      const question = q("checkboxes", { options, validation: { minSelections: 2, maxSelections: 2 } });
      expect(getAnswerValidationError(question, ["a"])).toMatch(/no mínimo 2 opções/);
      expect(getAnswerValidationError(question, ["a", "b"])).toBeNull();
      expect(getAnswerValidationError(question, ["a", "b", "c"])).toMatch(/no máximo 2 opções/);
      expect(getAnswerValidationError(question, ["a", "z"])).toMatch(/não existe mais/);
    });
  });

  it("linear_scale respeita min/max/step; rating vai de 1 ao máximo", () => {
    const scale = q("linear_scale", { scale: { min: 0, max: 10, step: 2 } });
    expect(getAnswerValidationError(scale, 4)).toBeNull();
    expect(getAnswerValidationError(scale, 5)).toMatch(/entre 0 e 10/);
    expect(getAnswerValidationError(scale, 12)).toMatch(/entre 0 e 10/);

    const rating = q("rating", { scale: { max: 5 } });
    expect(getAnswerValidationError(rating, 5)).toBeNull();
    expect(getAnswerValidationError(rating, 6)).toMatch(/entre 1 e 5/);
    expect(getAnswerValidationError(rating, 2.5)).toMatch(/entre 1 e 5/);
  });

  describe("grids", () => {
    const grid = { rows: ["r1", "r2"], cols: ["c1", "c2"] };

    it("requireAllRows exige todas as linhas", () => {
      const question = q("multiple_choice_grid", { grid, validation: { requireAllRows: true } });
      expect(getAnswerValidationError(question, { 0: "0-0" })).toMatch(/todas as linhas/);
      expect(getAnswerValidationError(question, { 0: "0-0", 1: "1-1" })).toBeNull();
      expect(getAnswerValidationError(q("checkbox_grid", { grid, validation: { requireAllRows: true } }), { 0: ["0-0"], 1: [] })).toMatch(
        /todas as linhas/,
      );
    });

    it("limitOneResponsePerColumn não deixa repetir coluna", () => {
      const question = q("multiple_choice_grid", { grid, activeFeatures: ["limitOneResponsePerColumn"] });
      expect(getAnswerValidationError(question, { 0: "0-1", 1: "1-1" })).toMatch(/uma linha/);
      expect(getAnswerValidationError(question, { 0: "0-0", 1: "1-1" })).toBeNull();

      const checkbox = q("checkbox_grid", { grid, activeFeatures: ["limitOneResponsePerColumn"] });
      expect(getAnswerValidationError(checkbox, { 0: ["0-0"], 1: ["1-0"] })).toMatch(/uma linha/);
    });
  });

  it("tipos sem regra de conteúdo passam", () => {
    expect(getAnswerValidationError(q("signature"), "data:image/png;base64,xx")).toBeNull();
  });

  it("file_upload: lista de ids de anexos, sem repetir e até maxFiles", () => {
    const upload = q("file_upload", { fileConfig: { maxFiles: 2 } });
    expect(getAnswerValidationError(upload, ["a", "b"])).toBeNull();
    expect(getAnswerValidationError(upload, ["a", "b", "c"])).toMatch(/no máximo 2 arquivos/);
    expect(getAnswerValidationError(upload, ["a", "a"])).toMatch(/inválido/);
    expect(getAnswerValidationError(upload, [{}])).toMatch(/inválido/);
    expect(getAnswerValidationError(upload, "a")).toMatch(/inválido/);
    expect(getAnswerValidationError(q("file_upload", { fileConfig: { maxFiles: 1 } }), ["a", "b"])).toMatch(/no máximo 1 arquivo\./);
  });
});
