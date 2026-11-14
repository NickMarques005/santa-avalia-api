import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { EvaluationModel } from "./evaluation.model";
import { generateOpaqueToken, hashOpaqueToken } from "@utils/helpers/token/opaqueToken.helper";

const base = () => ({
    contextType: "event",
    eventId: new Types.ObjectId(),
    formId: new Types.ObjectId(),
    projectId: new Types.ObjectId(),
    formAssignmentId: new Types.ObjectId(),
});
const external = () => ({ inviteId: new Types.ObjectId(), name: "Carlos", email: "carlos@ex.com" });

describe("Evaluation — membro OU externo", () => {
    it("aceita só membro", async () => {
        await expect(new EvaluationModel({ ...base(), evaluatorId: new Types.ObjectId() }).validate()).resolves.toBeUndefined();
    });
    it("aceita só externo", async () => {
        await expect(new EvaluationModel({ ...base(), external: external() }).validate()).resolves.toBeUndefined();
    });
    it("recusa nenhum dos dois", async () => {
        await expect(new EvaluationModel(base()).validate()).rejects.toThrow(/exatamente um avaliador/);
    });
    it("recusa os dois", async () => {
        const doc = new EvaluationModel({ ...base(), evaluatorId: new Types.ObjectId(), external: external() });
        await expect(doc.validate()).rejects.toThrow(/exatamente um avaliador/);
    });
});

describe("opaqueToken", () => {
    it("gera token de 64 hex e devolve o hash dele", () => {
        const { token, tokenHash } = generateOpaqueToken();
        expect(token).toMatch(/^[0-9a-f]{64}$/);
        expect(tokenHash).toBe(hashOpaqueToken(token));
        expect(tokenHash).not.toBe(token);
    });
});
