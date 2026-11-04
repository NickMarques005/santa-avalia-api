import { describe, expect, it } from "vitest";
import { Evaluation } from "@app-types/features/evaluation/evaluation.types";
import { evaluatorSocketRoom, toEvaluationProgressSummary } from "./evaluationSocketPayload.helper";

const SECRET = "RESPOSTA-SECRETA-DO-AVALIADOR";

const evaluation = (overrides: Partial<Evaluation> = {}): Evaluation =>
  ({
    id: "eval-1",
    contextType: "event",
    eventId: "event-1",
    formId: "form-1",
    projectId: "project-1",
    formAssignmentId: "fa-1",
    evaluatorId: "user-1",
    round: 2,
    answers: [
      { questionId: "q1", sectionId: "s1", questionType: "text", answer: SECRET, notes: SECRET },
      { questionId: "q2", sectionId: "s1", questionType: "rating", answer: 0 },
      { questionId: "q3", sectionId: "s1", questionType: "text", answer: "" },
      { questionId: "q4", sectionId: "s1", questionType: "text", answer: null },
      { questionId: "q5", sectionId: "s1", questionType: "checkbox", answer: false },
    ],
    generalFeedback: SECRET,
    status: "in_progress",
    finalGrade: 9.5,
    lockedAt: null,
    updatedAt: "2026-10-10T12:00:00.000Z",
    ...overrides,
  }) as Evaluation;

describe("toEvaluationProgressSummary", () => {
  it("nunca leva respostas, comentário, notas ou rubricas para a room do evento", () => {
    const summary = toEvaluationProgressSummary(evaluation());
    const serialized = JSON.stringify(summary);

    expect(serialized).not.toContain(SECRET);
    expect(summary).not.toHaveProperty("answers");
    expect(summary).not.toHaveProperty("generalFeedback");
    expect(summary).not.toHaveProperty("finalGrade");
    expect(summary).not.toHaveProperty("discardReason");
    expect(summary).not.toHaveProperty("discardedById");
    expect(Object.keys(summary).sort()).toEqual(
      ["answeredCount", "discarded", "evaluationId", "evaluatorId", "formAssignmentId", "locked", "projectId", "round", "startedLate", "status", "updatedAt"].sort(),
    );
  });

  it("expõe se foi iniciada com atraso (dado de andamento, não de conteúdo)", () => {
    expect(toEvaluationProgressSummary(evaluation()).startedLate).toBe(false);
    expect(toEvaluationProgressSummary(evaluation({ startedLate: true })).startedLate).toBe(true);
  });

  it("expõe se foi descartada da consolidação (sem o motivo)", () => {
    expect(toEvaluationProgressSummary(evaluation()).discarded).toBe(false);
    const summary = toEvaluationProgressSummary(evaluation({ discarded: true, discardReason: SECRET, discardedById: "org-1" }));
    expect(summary.discarded).toBe(true);
    expect(JSON.stringify(summary)).not.toContain(SECRET);
  });

  it("conta como respondida só a pergunta com valor (0 e false contam; vazio/null/undefined não)", () => {
    expect(toEvaluationProgressSummary(evaluation()).answeredCount).toBe(3);
    expect(toEvaluationProgressSummary(evaluation({ answers: [] })).answeredCount).toBe(0);
  });

  it("expõe status, round e se está bloqueada", () => {
    const summary = toEvaluationProgressSummary(evaluation({ status: "completed", lockedAt: "2026-10-10T13:00:00.000Z" }));
    expect(summary).toMatchObject({ evaluationId: "eval-1", evaluatorId: "user-1", round: 2, status: "completed", locked: true });
  });

  it("tolera avaliação sem answers/updatedAt", () => {
    const summary = toEvaluationProgressSummary(evaluation({ answers: undefined, updatedAt: undefined }));
    expect(summary.answeredCount).toBe(0);
    expect(summary.updatedAt).toBeNull();
  });
});

describe("evaluatorSocketRoom", () => {
  it("usa a room pessoal do avaliador (a mesma de notification:new)", () => {
    expect(evaluatorSocketRoom("abc123")).toBe("notifications_abc123");
  });
});
