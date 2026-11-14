import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import { hashOpaqueToken } from "@utils/helpers/token/opaqueToken.helper";

/** Regras do convite de avaliador externo (X2) com Mongo substituído: contexto, limite, alvos, conflito, token. */

const ids = vi.hoisted(() => ({
    event: "64b000000000000000000001",
    projA: "64b0000000000000000000a1",
    projB: "64b0000000000000000000b1",
    form1: "64b0000000000000000000f1",
    inviter: "64b0000000000000000000c1",
}));

const state = vi.hoisted(() => ({
    activeCount: 0,
    duplicate: null as unknown,
    userExists: null as unknown,
    forms: [] as unknown[],
    invite: null as any,
}));
const calls = vi.hoisted(() => ({ create: vi.fn(), mail: vi.fn(async () => undefined) }));

const lean = <T>(value: () => T) => ({ select: () => ({ lean: () => ({ exec: async () => value() }) }) });

vi.mock("../models/externalEvaluatorInvite.model", () => ({
    ExternalEvaluatorInviteModel: {
        countDocuments: vi.fn(async () => state.activeCount),
        exists: vi.fn(async () => state.duplicate),
        create: calls.create,
        findOne: vi.fn(() => ({ exec: async () => state.invite })),
    },
}));
vi.mock("@domains/formAssignments/models/formAssignment.model", () => ({
    FormAssignmentModel: {
        find: vi.fn(() =>
            lean(() => [
                { projectId: ids.projA, formId: ids.form1 },
                { projectId: ids.projB, formId: ids.form1 },
            ]),
        ),
    },
}));
vi.mock("@domains/projects/models/project.model", () => ({
    ProjectModel: {
        find: vi.fn(() =>
            lean(() => [
                { _id: ids.projA, name: "Projeto A", groupMembers: [{ email: "Carlos@Ex.com " }] },
                { _id: ids.projB, name: "Projeto B", groupMembers: [] },
            ]),
        ),
    },
}));
vi.mock("@domains/forms/models/form.model", () => ({ FormModel: { find: vi.fn(() => lean(() => state.forms)) } }));
vi.mock("@domains/users/models/user.model", () => ({
    UserModel: { exists: vi.fn(async () => state.userExists), findOne: vi.fn(() => lean(() => ({ name: "Ana" }))) },
}));
vi.mock("@domains/evaluations/models/evaluation.model", () => ({ EvaluationModel: { aggregate: vi.fn(async () => []) } }));
vi.mock("@domains/presentations/repositories/presentation-project.repository", () => ({ PresentationProjectRepository: {} }));
vi.mock("@domains/presentations/helpers/presentationAccess.helper", () => ({ loadPresentationForActor: vi.fn() }));
vi.mock("@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job", () => ({ addTransactionalEmailJob: calls.mail }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({
    resolveUserObjectId: vi.fn(async () => new Types.ObjectId(ids.inviter)),
}));

import {
    createExternalInviteService,
    deriveInviteStatus,
    MAX_ACTIVE_INVITES_PER_CONTEXT,
    regenerateExternalInviteService,
} from "./externalInvite.service";

const eventRef = (status = "in_progress") => ({ kind: "event" as const, event: { id: ids.event, name: "Feira", status } as any });
const input = (over: Record<string, unknown> = {}) => ({ name: "Carlos", email: "carlos@ex.com", targets: [], ...over });

beforeEach(() => {
    state.activeCount = 0;
    state.duplicate = null;
    state.userExists = null;
    state.forms = [];
    state.invite = null;
    calls.create.mockReset().mockImplementation(async (doc: any) => ({ toObject: () => ({ _id: "inv1", accessCount: 0, ...doc }) }));
    calls.mail.mockClear();
});

describe("createExternalInviteService", () => {
    it("bloqueia evento encerrado", async () => {
        await expect(createExternalInviteService(eventRef("closed"), "uid", input())).rejects.toThrow(/encerramento/);
    });

    it("bloqueia e-mail com convite ativo e o limite por contexto", async () => {
        state.duplicate = { _id: "x" };
        await expect(createExternalInviteService(eventRef(), "uid", input())).rejects.toThrow(/convite ativo/);
        state.duplicate = null;
        state.activeCount = MAX_ACTIVE_INVITES_PER_CONTEXT;
        await expect(createExternalInviteService(eventRef(), "uid", input())).rejects.toThrow(/Limite/);
    });

    it("recusa alvo fora do contexto", async () => {
        const targets = [{ projectId: ids.projA, formId: ids.inviter }];
        await expect(createExternalInviteService(eventRef(), "uid", input({ targets }))).rejects.toThrow(/não pertence/);
    });

    it("tira o projeto em conflito da seleção e avisa", async () => {
        const targets = [
            { projectId: ids.projA, formId: ids.form1 },
            { projectId: ids.projB, formId: ids.form1 },
        ];
        const result = await createExternalInviteService(eventRef(), "uid", input({ targets }));
        expect(calls.create.mock.calls[0][0].targets).toEqual([{ projectId: ids.projB, formId: ids.form1 }]);
        expect(result.warnings.conflictedProjects).toEqual(["Projeto A"]);
    });

    it("recusa quando a pessoa integra todos os projetos selecionados", async () => {
        const targets = [{ projectId: ids.projA, formId: ids.form1 }];
        await expect(createExternalInviteService(eventRef(), "uid", input({ targets }))).rejects.toThrow(/conflito/);
    });

    it("sem seleção guarda alvos vazios (= todos), avisa conta existente/upload e só persiste o hash do token", async () => {
        state.userExists = { _id: "u" };
        state.forms = [{ _id: ids.form1, name: "Ficha", sections: [{ content: [{ type: "question", questionType: "file_upload" }] }] }];
        const result = await createExternalInviteService(eventRef(), "uid", input());

        const saved = calls.create.mock.calls[0][0];
        expect(saved.targets).toEqual([]);
        expect(result.warnings.existingAccount).toBe(true);
        expect(result.warnings.formsWithUpload).toEqual([{ id: ids.form1, name: "Ficha" }]);

        const token = result.link.split("/avaliar/")[1];
        expect(saved.tokenHash).toBe(hashOpaqueToken(token));
        expect(JSON.stringify(saved)).not.toContain(token);
        expect(calls.mail).toHaveBeenCalledTimes(1);
    });
});

describe("regenerateExternalInviteService", () => {
    it("não reativa convite revogado nem vencido", async () => {
        state.invite = { status: "revoked", expiresAt: null };
        await expect(regenerateExternalInviteService(eventRef(), "uid", ids.inviter)).rejects.toThrow(/revogado/);
        state.invite = { status: "active", expiresAt: new Date(Date.now() - 1000) };
        await expect(regenerateExternalInviteService(eventRef(), "uid", ids.inviter)).rejects.toThrow(/vencido/);
    });

    it("troca o hash e reenvia o e-mail", async () => {
        const save = vi.fn();
        state.invite = { _id: "inv1", name: "Carlos", email: "carlos@ex.com", status: "active", expiresAt: null, tokenHash: "old", save, toObject() { return this; } };
        const result = await regenerateExternalInviteService(eventRef(), "uid", ids.inviter);
        expect(state.invite.tokenHash).toBe(hashOpaqueToken(result.link.split("/avaliar/")[1]));
        expect(save).toHaveBeenCalled();
        expect(calls.mail).toHaveBeenCalledTimes(1);
    });
});

describe("deriveInviteStatus", () => {
    it("revogado > vencido > ativo", () => {
        const past = new Date(Date.now() - 1000);
        expect(deriveInviteStatus({ status: "revoked", expiresAt: past })).toBe("revoked");
        expect(deriveInviteStatus({ status: "active", expiresAt: past })).toBe("expired");
        expect(deriveInviteStatus({ status: "active", expiresAt: null })).toBe("active");
    });
});
