import { describe, expect, it } from "vitest";
import { pickScoringSettings } from "./formStructureLock.helper";

const settings = (evaluation: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ evaluation, ...extra }) as any;

describe("pickScoringSettings — o que trava o modo de nota de um form publicado", () => {
  it("trocar scoringMode, maxScore ou a flag manual muda a assinatura (ficam travados no form publicado)", () => {
    const base = pickScoringSettings(settings({ scoringMode: "none", maxScore: 10, requireManualFinalGrade: false }));
    expect(pickScoringSettings(settings({ scoringMode: "enabled", maxScore: 10, requireManualFinalGrade: false }))).not.toBe(base);
    expect(pickScoringSettings(settings({ scoringMode: "none", maxScore: 100, requireManualFinalGrade: false }))).not.toBe(base);
    expect(pickScoringSettings(settings({ scoringMode: "none", maxScore: 10, requireManualFinalGrade: true }))).not.toBe(base);
  });

  it("flag ausente ≡ false: um form antigo não 'muda' quando o front passa a enviar `false`", () => {
    expect(pickScoringSettings(settings({ scoringMode: "none", maxScore: 10 }))).toBe(
      pickScoringSettings(settings({ scoringMode: "none", maxScore: 10, requireManualFinalGrade: false })),
    );
    expect(pickScoringSettings(undefined)).toBe(pickScoringSettings({} as any));
  });

  it("opções que não mexem na pontuação (experiência) não alteram a assinatura", () => {
    const a = pickScoringSettings(settings({ scoringMode: "none" }, { experience: { shuffleQuestions: false } }));
    const b = pickScoringSettings(settings({ scoringMode: "none" }, { experience: { shuffleQuestions: true } }));
    expect(a).toBe(b);
  });
});
