import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import {
  canRevisePresentationEvaluation,
  getPresentationEvaluationBlock,
  isPresentationProjectReleased,
} from "./presentationEvaluationAccess.helper";

const id = () => new Types.ObjectId();
const evaluator = id();
const [p1, p2, p3] = [id(), id(), id()];

const presentation = (overrides: Record<string, unknown> = {}) => ({
  _id: id(),
  name: "Banca",
  status: "in_progress" as const,
  creatorId: id(),
  participants: [{ userId: evaluator }],
  ...overrides,
});

describe("modo um projeto por vez", () => {
  const sequential = { settings: { evaluation: { mode: "sequential" as const } }, currentProjectId: p2, presentedProjectIds: [p1] };

  it("modo livre (ou sem configuração): tudo aberto", () => {
    expect(isPresentationProjectReleased({}, String(p3))).toBe(true);
    expect(isPresentationProjectReleased({ settings: { evaluation: { mode: "free" } } }, String(p3))).toBe(true);
  });

  it("sequencial: abre o da vez e os já apresentados; trava os que não tiveram vez", () => {
    expect(isPresentationProjectReleased(sequential, String(p2))).toBe(true);
    expect(isPresentationProjectReleased(sequential, String(p1))).toBe(true);
    expect(isPresentationProjectReleased(sequential, String(p3))).toBe(false);
  });

  it("a guarda da avaliação devolve PRESENTATION_PROJECT_NOT_RELEASED depois das guardas de status e membro", () => {
    expect(getPresentationEvaluationBlock(presentation(sequential), String(evaluator), String(p3))?.code).toBe(
      "PRESENTATION_PROJECT_NOT_RELEASED",
    );
    expect(getPresentationEvaluationBlock(presentation(sequential), String(evaluator), String(p2))).toBeNull();
    expect(getPresentationEvaluationBlock(presentation(sequential), String(id()), String(p3))?.code).toBe(
      "EVALUATOR_NOT_PRESENTATION_MEMBER",
    );
  });
});

describe("revisar após enviar", () => {
  const completed = { status: "completed", discarded: false, lockedAt: null };

  it("padrão ligado: enviada pode ser revisada com a apresentação em andamento", () => {
    expect(canRevisePresentationEvaluation(presentation(), completed)).toBe(true);
  });

  it("desligada, encerrada, não enviada, descartada ou bloqueada: não", () => {
    expect(canRevisePresentationEvaluation(presentation({ settings: { evaluation: { allowEditAfterSubmit: false } } }), completed)).toBe(false);
    expect(canRevisePresentationEvaluation(presentation({ status: "finished" }), completed)).toBe(false);
    expect(canRevisePresentationEvaluation(presentation(), { ...completed, status: "in_progress" })).toBe(false);
    expect(canRevisePresentationEvaluation(presentation(), { ...completed, discarded: true })).toBe(false);
    expect(canRevisePresentationEvaluation(presentation(), { ...completed, lockedAt: new Date() })).toBe(false);
  });
});
