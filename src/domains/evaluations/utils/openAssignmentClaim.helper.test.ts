import { describe, expect, it } from "vitest";
import {
    DEFAULT_OPEN_EVALUATORS_LIMIT,
    countSlotsLeft,
    resolveClaimBlock,
    resolveOpenEvaluatorsLimit,
    type ClaimInput,
} from "./openAssignmentClaim.helper";

const base = (overrides: Partial<ClaimInput> = {}): ClaimInput => ({
    canGrade: true,
    event: { status: "in_progress", isArchived: false },
    projectPublished: true,
    formPublished: true,
    accessMode: "open",
    alreadyListed: false,
    evaluatorCount: 0,
    openEvaluatorsLimit: 10,
    ...overrides,
});

describe("resolveOpenEvaluatorsLimit / countSlotsLeft", () => {
    it("ausente, nulo ou inválido cai no padrão (10)", () => {
        expect(resolveOpenEvaluatorsLimit(undefined)).toBe(DEFAULT_OPEN_EVALUATORS_LIMIT);
        expect(resolveOpenEvaluatorsLimit(null)).toBe(10);
        expect(resolveOpenEvaluatorsLimit(0)).toBe(10);
        expect(resolveOpenEvaluatorsLimit(NaN)).toBe(10);
    });
    it("usa o limite configurado e nunca devolve vagas negativas", () => {
        expect(resolveOpenEvaluatorsLimit(3)).toBe(3);
        expect(countSlotsLeft(3, 1)).toBe(2);
        expect(countSlotsLeft(3, 3)).toBe(0);
        expect(countSlotsLeft(3, 7)).toBe(0);
        expect(countSlotsLeft(undefined, 4)).toBe(6);
    });
});

describe("resolveClaimBlock", () => {
    it("vínculo aberto, evento em andamento, com vaga: libera", () => {
        expect(resolveClaimBlock(base())).toBeNull();
    });
    it("sem canGrade: 403 antes de qualquer outra checagem", () => {
        const block = resolveClaimBlock(base({ canGrade: false, event: { status: "draft" } }));
        expect(block).toMatchObject({ code: "INSUFFICIENT_EVENT_PERMISSION", status: 403 });
    });
    it.each([
        ["draft", "EVENT_NOT_IN_PROGRESS"],
        ["upcoming", "EVENT_NOT_IN_PROGRESS"],
        ["cancelled", "EVENT_ALREADY_FINISHED"],
        ["closed", "EVENT_ALREADY_FINISHED"],
    ])("evento %s bloqueia (%s)", (status, code) => {
        expect(resolveClaimBlock(base({ event: { status } }))).toMatchObject({ code, status: 409 });
    });
    it("evento arquivado bloqueia", () => {
        expect(resolveClaimBlock(base({ event: { status: "in_progress", isArchived: true } }))).toMatchObject({ code: "EVENT_ARCHIVED" });
    });
    it("vínculo restrito: só quem já consta na lista passa", () => {
        expect(resolveClaimBlock(base({ accessMode: "restricted" }))).toMatchObject({ code: "ASSIGNMENT_NOT_OPEN" });
        expect(resolveClaimBlock(base({ accessMode: "restricted", alreadyListed: true, evaluatorCount: 1 }))).toBeNull();
    });
    it("projeto ou formulário não publicado bloqueia", () => {
        expect(resolveClaimBlock(base({ projectPublished: false }))).toMatchObject({ code: "PROJECT_NOT_PUBLISHED" });
        expect(resolveClaimBlock(base({ formPublished: false }))).toMatchObject({ code: "FORM_NOT_PUBLISHED" });
    });
    it("lotado: bloqueia quem entra agora, não quem já está na lista", () => {
        expect(resolveClaimBlock(base({ evaluatorCount: 10 }))).toMatchObject({ code: "OPEN_ASSIGNMENT_FULL", status: 409 });
        expect(resolveClaimBlock(base({ evaluatorCount: 10, alreadyListed: true }))).toBeNull();
        expect(resolveClaimBlock(base({ evaluatorCount: 9 }))).toBeNull();
    });
    it("respeita o limite configurado no vínculo", () => {
        expect(resolveClaimBlock(base({ openEvaluatorsLimit: 2, evaluatorCount: 2 }))).toMatchObject({ code: "OPEN_ASSIGNMENT_FULL" });
        expect(resolveClaimBlock(base({ openEvaluatorsLimit: 2, evaluatorCount: 1 }))).toBeNull();
    });

    it("vagas encerradas bloqueiam quem é novo; quem já está no vínculo segue", () => {
        expect(resolveClaimBlock(base({ openClosed: true }))).toMatchObject({ code: "OPEN_ASSIGNMENT_CLOSED", status: 409 });
        expect(resolveClaimBlock(base({ openClosed: true, alreadyListed: true, evaluatorCount: 1 }))).toBeNull();
    });
});
