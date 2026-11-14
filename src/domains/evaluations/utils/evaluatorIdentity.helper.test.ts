import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import {
    evaluatorKeyOf,
    externalEvaluatorNameOf,
    isExternalEvaluation,
    memberEvaluatorIdOf,
} from "./evaluatorIdentity.helper";
import { consolidateAssignment } from "./consolidation/consolidation.helper";

const member = { evaluatorId: new Types.ObjectId("64b0000000000000000000c1"), external: null };
const externalA = { evaluatorId: null, external: { inviteId: new Types.ObjectId("64b0000000000000000000e1"), name: "Carlos" } };
const externalB = { evaluatorId: null, external: { inviteId: new Types.ObjectId("64b0000000000000000000e2"), name: "Bia" } };

describe("evaluatorIdentity", () => {
    it("membro usa o id do User; cada externo tem chave própria (nunca 'null' compartilhado)", () => {
        expect(evaluatorKeyOf(member)).toBe("64b0000000000000000000c1");
        expect(evaluatorKeyOf(externalA)).toBe("external:64b0000000000000000000e1");
        expect(evaluatorKeyOf(externalA)).not.toBe(evaluatorKeyOf(externalB));
    });

    it("identifica externo, nome e id de membro", () => {
        expect(isExternalEvaluation(member)).toBe(false);
        expect(isExternalEvaluation(externalA)).toBe(true);
        expect(externalEvaluatorNameOf(externalA)).toBe("Carlos");
        expect(externalEvaluatorNameOf(member)).toBeNull();
        expect(memberEvaluatorIdOf(externalA)).toBeNull();
        expect(memberEvaluatorIdOf(member)).toBe("64b0000000000000000000c1");
    });
});

describe("consolidação com avaliador externo", () => {
    it("na média ponderada o externo entra com o peso MÉDIO dos membros", () => {
        const result = consolidateAssignment({
            method: "weightedMean",
            maxScore: 10,
            weightByEvaluator: new Map([
                ["m1", 1],
                ["m2", 3],
            ]),
            evaluations: [
                { id: "a", evaluatorId: "m1", finalPercentage: 40, discarded: false },
                { id: "b", evaluatorId: "m2", finalPercentage: 80, discarded: false },
                { id: "c", evaluatorId: evaluatorKeyOf(externalA), finalPercentage: 100, discarded: false },
            ],
        });
        const external = result.entries.find((entry) => entry.evaluationId === "c");
        expect(external?.weight).toBe(2);
        // (40·1 + 80·3 + 100·2) / 6 = 80
        expect(result.percentage).toBe(80);
    });
});
