import { describe, expect, it } from "vitest";
import type { IFormSection } from "@domains/forms/models/form.model.types";
import type { IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { calculateFormScore, findInvalidAnswers, findMissingRequiredQuestions } from "./scoreCalculator";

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

describe("calculateFormScore — opção \"Outro\"", () => {
  const options = [
    { id: "a", label: "A", weight: { enabled: true, points: 10 } },
    { id: "b", label: "B", weight: { enabled: true, points: 0 } },
  ];
  const choice = (questionType: string, optionsConfig: Record<string, unknown>, opts = options) =>
    section("s1", [question("q1", { questionType, options: opts, optionsConfig })], { enabled: true, maxPoints: 10 });
  const other = { allowOther: true, otherWeight: { enabled: true, points: 4 } };

  it("multiple_choice e dropdown: \"Outro\" vale o peso configurado, seja qual for o texto", () => {
    for (const type of ["multiple_choice", "dropdown"]) {
      const sections = [choice(type, other)];
      expect(calculateFormScore(sections, [answer("q1", "__other__:qualquer coisa")]).totalEarnedPoints).toBe(4);
      expect(calculateFormScore(sections, [answer("q1", "__other__:outra")]).totalEarnedPoints).toBe(4);
      expect(calculateFormScore(sections, [answer("q1", "a")]).totalEarnedPoints).toBe(10);
    }
  });

  it("sem peso configurado (ou sem allowOther), \"Outro\" vale 0", () => {
    expect(calculateFormScore([choice("multiple_choice", { allowOther: true })], [answer("q1", "__other__:x")]).totalEarnedPoints).toBe(0);
    expect(calculateFormScore([choice("multiple_choice", { otherWeight: other.otherWeight })], [answer("q1", "__other__:x")]).totalEarnedPoints).toBe(0);
  });

  it("checkboxes: soma o peso de \"Outro\" com o das demais, limitado à nota", () => {
    const opts = [
      { id: "a", label: "A", weight: { enabled: true, points: 3 } },
      { id: "b", label: "B", weight: { enabled: true, points: 3 } },
    ];
    const sections = [choice("checkboxes", { allowOther: true, otherWeight: { enabled: true, points: 4 } }, opts)];
    expect(calculateFormScore(sections, [answer("q1", ["a", "__other__:z"])]).totalEarnedPoints).toBe(7);
    expect(calculateFormScore(sections, [answer("q1", ["a", "b", "__other__:z"])]).totalEarnedPoints).toBe(10);
    expect(calculateFormScore(sections, [answer("q1", ["a"])]).totalEarnedPoints).toBe(3);
  });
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

describe("findInvalidAnswers", () => {
  it("lista só respostas preenchidas que violam a config", () => {
    const sections = [
      section("s1", [
        question("a", { questionType: "number", min: 1, max: 5 }),
        question("b", { questionType: "number", min: 1 }),
        question("c", { questionType: "number", max: 1 }),
      ], undefined),
    ];
    const result = findInvalidAnswers(sections, [answer("a", 9), answer("b", 3)]);
    expect(result.map((r) => r.questionId)).toEqual(["a"]);
    expect(result[0].message).toMatch(/máximo 5/);
  });
});

describe("findMissingRequiredQuestions — resposta vazia", () => {
  it("checkboxes sem opção e grid sem linha respondida não cumprem a obrigatoriedade", () => {
    const sections = [
      section("s1", [question("a", { isRequired: true }), question("b", { isRequired: true }), question("c", { isRequired: true })], undefined),
    ];
    const missing = findMissingRequiredQuestions(sections, [answer("a", []), answer("b", { 0: [] }), answer("c", 0)]);
    expect(missing.map((m) => m.questionId)).toEqual(["a", "b"]);
  });
});

describe("lógica condicional — nota e obrigatórias só olham o que o avaliador viu", () => {
  const weighted = (id: string, maxPoints: number, extra: QuestionOverrides = {}) =>
    question(id, { weight: { enabled: true, percentage: 50, maxPoints, scoringType: "auto" }, ...extra });
  const trigger = question("t", {
    questionType: "multiple_choice",
    options: [
      { id: "yes", label: "Sim" },
      { id: "no", label: "Não" },
    ],
    weight: undefined,
  });
  const showIfNo = { conditional: { visibleIf: { match: "all", conditions: [{ questionId: "t", operator: "equals", value: "no" }] } } };
  const finalPercentage = (sections: IFormSection[], answers: IEvaluationAnswer[]) => calculateFormScore(sections, answers, 10).finalPercentage;

  it("questão oculta com peso não impede a nota máxima (peso redistribuído entre as visíveis)", () => {
    const sections = [section("s1", [trigger, weighted("a", 6), weighted("b", 4, showIfNo)], { enabled: true, maxPoints: 10 })];

    // Oculta ("Sim"): só "a" conta e vale a seção inteira.
    const hidden = calculateFormScore(sections, [answer("t", "yes"), answer("a", 5)], 10);
    expect(hidden.finalPercentage).toBe(100);
    expect(hidden.finalScore).toBe(10);
    expect(hidden.totalQuestions).toBe(1);

    // Visível ("Não"): as duas contam com os pesos originais.
    expect(finalPercentage(sections, [answer("t", "no"), answer("a", 5), answer("b", 5)])).toBe(100);
    expect(finalPercentage(sections, [answer("t", "no"), answer("a", 5), answer("b", 0)])).toBe(60);
  });

  it("resposta guardada de questão oculta é ignorada", () => {
    const sections = [section("s1", [trigger, weighted("a", 6), weighted("b", 4, showIfNo)], { enabled: true, maxPoints: 10 })];
    expect(finalPercentage(sections, [answer("t", "yes"), answer("a", 5), answer("b", 5)])).toBe(100);
    expect(finalPercentage(sections, [answer("t", "yes"), answer("a", 0), answer("b", 5)])).toBe(0);
  });

  it("reescala dentro da seção preserva o peso da seção no formulário", () => {
    const sections = [
      section("s1", [trigger, weighted("a", 3), weighted("b", 3, showIfNo)], { enabled: true, maxPoints: 6 }),
      section("s2", [weighted("c", 4)], { enabled: true, maxPoints: 4 }),
    ];
    // "b" oculta: s1 continua valendo 6 de 10; metade em "a" e tudo em "c" = 3 + 4.
    const result = calculateFormScore(sections, [answer("t", "yes"), answer("a", 2.5), answer("c", 5)], 10);
    expect(result.totalMaxPoints).toBe(10);
    expect(result.totalEarnedPoints).toBeCloseTo(7);
  });

  it("seção inteira sem questão ativa sai do cálculo e as demais renormalizam", () => {
    const sections = [
      section("s1", [trigger, weighted("a", 6)], { enabled: true, maxPoints: 6 }),
      section("s2", [weighted("b", 4, showIfNo)], { enabled: true, maxPoints: 4 }),
    ];
    const result = calculateFormScore(sections, [answer("t", "yes"), answer("a", 5)], 10);
    expect(result.sectionsScore.map((s) => s.sectionId)).toEqual(["s1", "s2"]);
    expect(result.sectionsScore[1].maxPoints).toBe(0);
    expect(result.totalMaxPoints).toBe(6);
    expect(result.finalPercentage).toBe(100);
  });

  it("seção pulada por goto não conta na nota", () => {
    const sections = [
      { ...section("s1", [weighted("a", 5)], { enabled: true, maxPoints: 5 }), flow: { default: { type: "goto", sectionId: "s3" } } } as IFormSection,
      section("s2", [weighted("b", 5)], { enabled: true, maxPoints: 5 }),
      section("s3", [weighted("c", 5)], { enabled: true, maxPoints: 5 }),
    ];
    const result = calculateFormScore(sections, [answer("a", 5), answer("c", 5)], 10);
    expect(result.sectionsScore.map((s) => s.sectionId)).toEqual(["s1", "s3"]);
    expect(result.finalPercentage).toBe(100);
  });

  it("envio antecipado (endAction submit) não deixa as seções seguintes derrubarem a nota", () => {
    const sections = [
      { ...section("s1", [weighted("a", 5)], { enabled: true, maxPoints: 5 }), endAction: "submit" } as IFormSection,
      section("s2", [weighted("b", 5)], { enabled: true, maxPoints: 5 }),
    ];
    expect(finalPercentage(sections, [answer("a", 5)])).toBe(100);
  });

  it("peso manual de questão oculta nunca vira pendência", () => {
    const manual = weighted("m", 4, { ...showIfNo, weight: { enabled: true, percentage: 50, maxPoints: 4, scoringType: "manual" } });
    const sections = [section("s1", [trigger, weighted("a", 6), manual], { enabled: true, maxPoints: 10 })];
    expect(calculateFormScore(sections, [answer("t", "yes"), answer("a", 5), answer("m", "texto")], 10).questionsPendingManualScore).toEqual([]);
  });

  it("propriedade: nota máxima em tudo que está ativo dá sempre 100%", () => {
    const sections = [
      section("s1", [trigger, weighted("a", 3), weighted("b", 2, showIfNo), weighted("c", 1)], { enabled: true, maxPoints: 6 }),
      section("s2", [weighted("d", 4, showIfNo)], { enabled: true, maxPoints: 4 }),
    ];
    for (const choice of ["yes", "no", undefined]) {
      const answers = [answer("t", choice), answer("a", 5), answer("b", 5), answer("c", 5), answer("d", 5)];
      expect(finalPercentage(sections, answers)).toBe(100);
    }
  });

  it("obrigatórias: oculta não bloqueia o envio, visível sem resposta bloqueia", () => {
    const sections = [section("s1", [trigger, question("j", { isRequired: true, ...showIfNo })], undefined)];
    expect(findMissingRequiredQuestions(sections, [answer("t", "yes")])).toEqual([]);
    expect(findMissingRequiredQuestions(sections, [answer("t", "no")]).map((m) => m.questionId)).toEqual(["j"]);
  });

  it("obrigatória depois de um envio antecipado não é exigida", () => {
    const sections = [
      { ...section("s1", [question("a")], undefined), endAction: "submit" } as IFormSection,
      section("s2", [question("b", { isRequired: true })], undefined),
    ];
    expect(findMissingRequiredQuestions(sections, [])).toEqual([]);
  });

  it("resposta inválida em questão oculta é ignorada", () => {
    const limited = question("j", { questionType: "short_text", validation: { maxLength: 3 }, ...showIfNo });
    const sections = [section("s1", [trigger, limited], undefined)];
    expect(findInvalidAnswers(sections, [answer("t", "yes"), answer("j", "texto muito longo")])).toEqual([]);
  });
});
