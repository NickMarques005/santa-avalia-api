import { describe, expect, it } from "vitest";
import type { IFormSection } from "@app-types/models/form.model.types";
import type { IEvaluationAnswer } from "@app-types/models/evaluation.model.types";
import { calculateFormScore, findMissingRequiredQuestions } from "./scoreCalculator";

type QuestionOverrides = Record<string, unknown>;

const question = (id: string, overrides: QuestionOverrides = {}) =>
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

const section = (id: string, content: unknown[], weight: { enabled: boolean; maxPoints: number } | undefined): IFormSection =>
  ({ id, order: 0, content, weight: weight && { percentage: 100, ...weight } }) as IFormSection;

const answer = (questionId: string, value: unknown, extra: Partial<IEvaluationAnswer> = {}): IEvaluationAnswer => ({
  questionId,
  sectionId: "s1",
  questionType: "rating",
  answer: value as any,
  ...extra,
});

const MANUAL = { enabled: true, percentage: 100, maxPoints: 10, scoringType: "manual" };

describe("calculateFormScore — nota e escala", () => {
  const sections = [section("s1", [question("q1")], { enabled: true, maxPoints: 10 })];

  it("rating 4/5 de 10 pts = 8 pts = 80%; na escala 10 a nota é 8", () => {
    const result = calculateFormScore(sections, [answer("q1", 4)]);
    expect(result).toMatchObject({ totalEarnedPoints: 8, totalMaxPoints: 10, finalPercentage: 80, finalScore: 8, gradable: true });
  });

  it("a escala vem do 3º parâmetro: o mesmo percentual vira 80 na escala 100 e 4 na escala 5", () => {
    expect(calculateFormScore(sections, [answer("q1", 4)], 100).finalScore).toBe(80);
    expect(calculateFormScore(sections, [answer("q1", 4)], 5).finalScore).toBe(4);
    expect(calculateFormScore(sections, [answer("q1", 4)], 100).finalPercentage).toBe(80);
  });

  it("sem o parâmetro, a escala padrão é 10", () => {
    expect(calculateFormScore(sections, [answer("q1", 5)]).finalScore).toBe(10);
  });

  it("arredonda nota e percentual a 2 casas", () => {
    const result = calculateFormScore(sections, [answer("q1", 1)], 7); // 20% de 7 = 1,4
    expect(result.finalScore).toBe(1.4);
    const third = calculateFormScore([section("s1", [question("q1", { scale: { max: 3 } })], { enabled: true, maxPoints: 10 })], [answer("q1", 1)]);
    // os pontos da questão já saem arredondados (3,33 de 10) ⇒ 33,3% — o percentual deriva dos pontos
    expect(third.finalPercentage).toBe(33.3);
    expect(third.finalScore).toBe(3.33);
  });
});

describe("calculateFormScore — gradable (nunca confundir ausência com 0)", () => {
  it("nenhuma seção/questão com peso ⇒ gradable=false (o 0 de finalScore NÃO é uma nota)", () => {
    const result = calculateFormScore([section("s1", [question("q1", { weight: undefined })], undefined)], [answer("q1", 5)]);
    expect(result.gradable).toBe(false);
    expect(result.totalMaxPoints).toBe(0);
    expect(result.finalScore).toBe(0);
  });

  it("seção com peso desligado ⇒ gradable=false", () => {
    const result = calculateFormScore([section("s1", [question("q1")], { enabled: false, maxPoints: 10 })], [answer("q1", 5)]);
    expect(result.gradable).toBe(false);
  });

  it("nota 0 legítima (pontuável, avaliador deu a menor nota) é gradable=true com finalScore 0", () => {
    const result = calculateFormScore([section("s1", [question("q1")], { enabled: true, maxPoints: 10 })], [answer("q1", 0)]);
    expect(result.gradable).toBe(true);
    expect(result.finalScore).toBe(0);
  });
});

describe("calculateFormScore — questionsPendingManualScore", () => {
  const sections = [section("s1", [question("auto1"), question("man1", { weight: MANUAL, questionType: "long_text" })], { enabled: true, maxPoints: 20 })];

  it("manual RESPONDIDA sem rubrica/nota manual ⇒ listada (e segue contando em questionsNeedingReview)", () => {
    const result = calculateFormScore(sections, [answer("auto1", 5), answer("man1", "texto longo", { questionType: "long_text" })]);
    expect(result.questionsPendingManualScore).toEqual(["man1"]);
    expect(result.questionsNeedingReview).toBe(1);
  });

  it("manual NÃO respondida ⇒ não listada (opcional não respondida conta 0 e não bloqueia)", () => {
    const result = calculateFormScore(sections, [answer("auto1", 5)]);
    expect(result.questionsPendingManualScore).toEqual([]);
    expect(result.questionsNeedingReview).toBe(1);
  });

  it("manual respondida COM rubrica ⇒ não listada e os pontos entram na nota", () => {
    const rubric = { selectedLevelId: "l1", levelLabel: "Bom", points: 8 };
    const result = calculateFormScore(sections, [
      answer("auto1", 5),
      answer("man1", "texto", { questionType: "long_text", scoringData: { questionId: "man1", rubric } }),
    ]);
    expect(result.questionsPendingManualScore).toEqual([]);
    expect(result.totalEarnedPoints).toBe(18);
  });

  it("manual respondida COM nota manual direta ⇒ não listada", () => {
    const result = calculateFormScore(sections, [
      answer("auto1", 5),
      answer("man1", "texto", { questionType: "long_text", scoringData: { questionId: "man1", manualScore: { points: 3 } } }),
    ]);
    expect(result.questionsPendingManualScore).toEqual([]);
  });

  it("questão automática nunca entra na lista, mesmo sem resposta", () => {
    const result = calculateFormScore([section("s1", [question("auto1")], { enabled: true, maxPoints: 10 })], []);
    expect(result.questionsPendingManualScore).toEqual([]);
  });
});

describe("findMissingRequiredQuestions", () => {
  it("lista só as obrigatórias sem resposta", () => {
    const sections = [section("s1", [question("a", { isRequired: true }), question("b", { isRequired: true }), question("c")], undefined)];
    expect(findMissingRequiredQuestions(sections, [answer("a", 3)]).map((m) => m.questionId)).toEqual(["b"]);
  });
});
