import { describe, expect, it } from "vitest";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { rescoreSubmittedGrade, resolveSubmissionGrade, type SubmissionGradeForm } from "./submissionGrade.helper";

const question = (id: string, overrides: Record<string, unknown> = {}) =>
  ({
    type: "question",
    id,
    order: 0,
    activeFeatures: [],
    questionType: "rating",
    question: `Questão ${id}`,
    scale: { max: 5 },
    weight: { enabled: true, percentage: 100, maxPoints: 10, scoringType: "auto" },
    ...overrides,
  }) as any;

const MANUAL = { enabled: true, percentage: 100, maxPoints: 10, scoringType: "manual" };

const form = (evaluation: Record<string, unknown>, content: unknown[] = [question("q1")], scoring?: { maxScore?: number }): SubmissionGradeForm =>
  ({
    sections: [{ id: "s1", order: 0, content, weight: { enabled: true, percentage: 100, maxPoints: 10 * content.length } }],
    settings: { evaluation },
    scoring,
  }) as any;

const answer = (questionId: string, value: unknown, extra: Partial<IEvaluationAnswer> = {}): IEvaluationAnswer => ({
  questionId,
  sectionId: "s1",
  questionType: "rating",
  answer: value as any,
  ...extra,
});

const NO_GRADE = { finalGrade: null, finalPercentage: null, gradeSource: null };

const expectBadRequest = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (err: any) {
    expect(err).toMatchObject({ statusCode: 400, code });
    return err;
  }
  throw new Error(`esperava 400 ${code}, mas não lançou`);
};

describe("modo none (padrão): sem nota, nunca 0", () => {
  it.each([
    ["scoring none, flag ausente", { scoringMode: "none" }],
    ["scoring none, flag false", { scoringMode: "none", requireManualFinalGrade: false }],
    ["settings vazias (form legado)", {}],
  ])("%s ⇒ tudo null mesmo com perguntas pontuáveis", (_name, evaluation) => {
    expect(resolveSubmissionGrade({ form: form(evaluation), answers: [answer("q1", 5)] })).toEqual(NO_GRADE);
  });

  it("ignora a nota que o cliente mandar", () => {
    expect(resolveSubmissionGrade({ form: form({ scoringMode: "none" }), answers: [], inputFinalGrade: 9 })).toEqual(NO_GRADE);
  });
});

describe("modo manual (scoring none + requireManualFinalGrade)", () => {
  const manualForm = (maxScore?: number, scoring?: { maxScore?: number }) =>
    form({ scoringMode: "none", requireManualFinalGrade: true, maxScore }, [question("q1")], scoring);

  it("sem nota ⇒ 400 FINAL_GRADE_REQUIRED (com a escala nos detalhes)", () => {
    const err = expectBadRequest(() => resolveSubmissionGrade({ form: manualForm(100), answers: [] }), "FINAL_GRADE_REQUIRED");
    expect(err.details).toEqual({ maxScore: 100 });
  });

  it.each([-0.01, -5, 10.01, 100, Number.NaN, Number.POSITIVE_INFINITY])("nota %s fora de 0..10 ⇒ 400 FINAL_GRADE_OUT_OF_RANGE", (value) => {
    expectBadRequest(() => resolveSubmissionGrade({ form: manualForm(10), answers: [], inputFinalGrade: value }), "FINAL_GRADE_OUT_OF_RANGE");
  });

  it("limites 0 e maxScore são válidos; 0 é uma nota real (≠ sem nota)", () => {
    expect(resolveSubmissionGrade({ form: manualForm(10), answers: [], inputFinalGrade: 0 })).toEqual({
      finalGrade: 0,
      finalPercentage: 0,
      gradeSource: "manual",
    });
    expect(resolveSubmissionGrade({ form: manualForm(10), answers: [], inputFinalGrade: 10 })).toEqual({
      finalGrade: 10,
      finalPercentage: 100,
      gradeSource: "manual",
    });
  });

  it("escala 100 aceita 87,5 e grava o percentual", () => {
    expect(resolveSubmissionGrade({ form: manualForm(100), answers: [], inputFinalGrade: 87.5 })).toEqual({
      finalGrade: 87.5,
      finalPercentage: 87.5,
      gradeSource: "manual",
    });
  });

  it("arredonda a nota a 2 casas antes de gravar e de calcular o percentual", () => {
    expect(resolveSubmissionGrade({ form: manualForm(10), answers: [], inputFinalGrade: 8.456 })).toEqual({
      finalGrade: 8.46,
      finalPercentage: 84.6,
      gradeSource: "manual",
    });
  });

  it("a escala vem das settings, não do scoring legado (100 nas settings, 10 no scoring ⇒ vale 100)", () => {
    expect(resolveSubmissionGrade({ form: manualForm(100, { maxScore: 10 }), answers: [], inputFinalGrade: 55 }).finalPercentage).toBe(55);
  });

  it("sem escala nas settings usa a do scoring e, na falta dela, 10", () => {
    expect(resolveSubmissionGrade({ form: manualForm(undefined, { maxScore: 20 }), answers: [], inputFinalGrade: 10 }).finalPercentage).toBe(50);
    expect(resolveSubmissionGrade({ form: manualForm(undefined), answers: [], inputFinalGrade: 5 }).finalPercentage).toBe(50);
  });

  it("não olha respostas nem rubricas pendentes (a nota é do avaliador)", () => {
    const f = form({ scoringMode: "none", requireManualFinalGrade: true }, [question("m1", { weight: MANUAL, questionType: "long_text" })]);
    expect(resolveSubmissionGrade({ form: f, answers: [answer("m1", "texto")], inputFinalGrade: 7 }).gradeSource).toBe("manual");
  });
});

describe("modo calculado (scoringMode enabled)", () => {
  it("nota e percentual saem do scoring, na escala das settings", () => {
    const result = resolveSubmissionGrade({ form: form({ scoringMode: "enabled", maxScore: 100 }), answers: [answer("q1", 4)] });
    expect(result).toEqual({ finalGrade: 80, finalPercentage: 80, gradeSource: "calculated" });
  });

  it("a escala das settings vence a do scoring legado", () => {
    const f = form({ scoringMode: "enabled", maxScore: 100 }, [question("q1")], { maxScore: 10 });
    expect(resolveSubmissionGrade({ form: f, answers: [answer("q1", 4)] }).finalGrade).toBe(80);
  });

  it("ignora a nota que o cliente mandar (o servidor é a verdade)", () => {
    const result = resolveSubmissionGrade({ form: form({ scoringMode: "enabled" }), answers: [answer("q1", 4)], inputFinalGrade: 1 });
    expect(result.finalGrade).toBe(8);
  });

  it("a flag manual é ignorada com o scoring ligado (R2)", () => {
    const result = resolveSubmissionGrade({
      form: form({ scoringMode: "enabled", requireManualFinalGrade: true }),
      answers: [answer("q1", 5)],
      inputFinalGrade: 3,
    });
    expect(result).toMatchObject({ finalGrade: 10, gradeSource: "calculated" });
  });

  it("scoring ligado mas sem nenhuma questão pontuada ⇒ sem nota (null), sem bloquear o avaliador", () => {
    const f = form({ scoringMode: "enabled" }, [question("q1", { weight: undefined })]);
    f.sections[0].weight = undefined;
    expect(resolveSubmissionGrade({ form: f, answers: [answer("q1", 5)] })).toEqual(NO_GRADE);
  });

  it("nota 0 legítima é gravada como 0 (≠ null)", () => {
    expect(resolveSubmissionGrade({ form: form({ scoringMode: "enabled" }), answers: [answer("q1", 0)] })).toEqual({
      finalGrade: 0,
      finalPercentage: 0,
      gradeSource: "calculated",
    });
  });

  describe("rubrica manual pendente", () => {
    const f = () => form({ scoringMode: "enabled" }, [question("a1"), question("m1", { weight: MANUAL, questionType: "long_text", question: "Originalidade" })]);

    it("respondida e sem rubrica ⇒ 400 MANUAL_SCORE_PENDING listando o título e os ids", () => {
      const err = expectBadRequest(
        () => resolveSubmissionGrade({ form: f(), answers: [answer("a1", 5), answer("m1", "texto", { questionType: "long_text" })] }),
        "MANUAL_SCORE_PENDING",
      );
      expect(err.message).toContain("Originalidade");
      expect(err.details).toEqual({ questionIds: ["m1"] });
    });

    it("não respondida (opcional) não bloqueia e conta 0", () => {
      const result = resolveSubmissionGrade({ form: f(), answers: [answer("a1", 5)] });
      expect(result).toMatchObject({ finalPercentage: 50, gradeSource: "calculated" });
    });

    it("respondida com rubrica envia e soma os pontos", () => {
      const rubric = { selectedLevelId: "l1", levelLabel: "Bom", points: 10 };
      const result = resolveSubmissionGrade({
        form: f(),
        answers: [answer("a1", 5), answer("m1", "texto", { questionType: "long_text", scoringData: { questionId: "m1", rubric } })],
      });
      expect(result.finalPercentage).toBe(100);
    });
  });
});

describe("rescoreSubmittedGrade — renotar enviadas numa revisão do form", () => {
  const enabled = { scoringMode: "enabled", maxScore: 10 };

  it("calculada: recalcula pelas respostas guardadas", () => {
    const result = rescoreSubmittedGrade({ form: form(enabled), answers: [answer("q1", 5)], previousPercentage: 40 });
    expect(result).toEqual({ ok: true, grade: { finalGrade: 10, finalPercentage: 100, gradeSource: "calculated" } });
  });

  it("questão não aplicável sai da nota (renormaliza entre as demais)", () => {
    const content = [question("q1"), question("q2")];
    const answers = [answer("q1", 5)];
    const withoutNa = rescoreSubmittedGrade({ form: form(enabled, content), answers, previousPercentage: null });
    const withNa = rescoreSubmittedGrade({ form: form(enabled, content), answers, notApplicableQuestionIds: ["q2"], previousPercentage: null });
    expect(withoutNa).toMatchObject({ ok: true, grade: { finalPercentage: 50 } });
    expect(withNa).toMatchObject({ ok: true, grade: { finalPercentage: 100 } });
  });

  it("manual: mantém o percentual e converte para a nova escala", () => {
    const result = rescoreSubmittedGrade({ form: form({ scoringMode: "none", requireManualFinalGrade: true, maxScore: 20 }), answers: [], previousPercentage: 80 });
    expect(result).toEqual({ ok: true, grade: { finalGrade: 16, finalPercentage: 80, gradeSource: "manual" } });
  });

  it("sem nota continua sem nota", () => {
    expect(rescoreSubmittedGrade({ form: form({ scoringMode: "none" }), answers: [], previousPercentage: null })).toEqual({ ok: true, grade: NO_GRADE });
  });

  it("manual sem pontos vira falha (nunca lança)", () => {
    const result = rescoreSubmittedGrade({
      form: form(enabled, [question("m", { questionType: "long_text", weight: MANUAL })]),
      answers: [answer("m", "texto", { questionType: "long_text" })],
      previousPercentage: 50,
    });
    expect(result).toMatchObject({ ok: false, code: "MANUAL_SCORE_PENDING", questionIds: ["m"] });
  });
});
