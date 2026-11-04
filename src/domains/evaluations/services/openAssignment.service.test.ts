import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `claimEvaluationService` com Mongo/serviços SUBSTITUÍDOS: prova a ordem das regras (permissão → estado → vaga →
 * criação), a idempotência e a compensação (tira o avaliador da lista se a avaliação não pôde ser criada).
 */

const state = vi.hoisted(() => ({
    assignment: null as any,
    fresh: null as any,
    existingEvaluation: null as any,
    project: { name: "Projeto Solar", isPublished: true, groupMembers: [] } as any,
    form: { status: "published" } as any,
    pushResult: {} as any,
    createError: null as any,
    latestRound: 0,
}));

const calls = vi.hoisted(() => ({
    push: vi.fn(),
    pull: vi.fn(),
    create: vi.fn(),
    notify: vi.fn(),
    conflict: vi.fn(),
}));

const chain = <T>(value: () => T) => ({ select: () => ({ lean: async () => value() }), lean: async () => value() });

vi.mock("../models/evaluation.model", () => ({ EvaluationModel: { findOne: vi.fn(() => ({ lean: async () => state.existingEvaluation })) } }));
vi.mock("@domains/projects/models/project.model", () => ({ ProjectModel: { findOne: vi.fn(() => chain(() => state.project)) } }));
vi.mock("@domains/forms/models/form.model", () => ({ FormModel: { findOne: vi.fn(() => chain(() => state.form)) } }));
vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
    FormAssignmentRepository: {
        findById: vi.fn(async () => (calls.push.mock.calls.length > 0 && state.fresh ? state.fresh : state.assignment)),
        pushEvaluatorIfRoom: calls.push,
        pullEvaluator: calls.pull,
        findRawByEvent: vi.fn(),
    },
}));
vi.mock("@domains/eventSessions/repositories/projectSessionAssignment.repository", () => ({
    ProjectSessionAssignmentRepository: { findByFormAssignmentId: vi.fn(async () => null) },
}));
vi.mock("@domains/eventSessions/repositories/eventSession.repository", () => ({ EventSessionRepository: { findById: vi.fn() } }));
vi.mock("../repositories/evaluations.repository", () => ({
    EvaluationsRepository: {
        findLatestRoundByFormAssignment: vi.fn(async () => state.latestRound),
        createEvaluation: calls.create,
    },
}));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: vi.fn(async () => null) }));
vi.mock("./evaluatorConflict.service", () => ({
    assertEvaluatorsNotInProjectGroup: calls.conflict,
    loadConflictedPairs: vi.fn(async () => new Set()),
}));
vi.mock("./availabilityContext.service", () => ({ loadAvailabilityContext: vi.fn(async () => new Map()) }));
vi.mock("./evaluation.service", () => ({
    fmt: (doc: any) => ({ ...doc, id: String(doc._id ?? doc.id ?? "ev-new") }),
    notifyEvaluationChange: calls.notify,
    buildEvaluationPayloadsForAssignment: (_eventId: string, assignment: any, round: number) =>
        assignment.gradedEvaluators.map((e: any) => ({ evaluatorId: e.userId, round, status: "available" })),
}));

import { claimEvaluationService } from "./openAssignment.service";

const USER_ID = "507f1f77bcf86cd799439011";
const member = (overrides: Record<string, unknown> = {}) => ({ id: USER_ID, uid: "u-1", name: "Ana", role: "avaliador", isOrganizer: false, ...overrides });
const event = (overrides: Record<string, unknown> = {}) =>
    ({
        id: "ev1",
        status: "in_progress",
        isArchived: false,
        members: [member()],
        settings: { roles: { avaliador: { canGrade: true } } },
        ...overrides,
    }) as any;

const assignment = (overrides: Record<string, unknown> = {}) => ({
    _id: "fa1",
    eventId: "ev1",
    formId: "f1",
    projectId: "p1",
    accessMode: "open",
    restrictedToSessionPeriod: false,
    openEvaluatorsLimit: 10,
    gradedEvaluators: [],
    ...overrides,
});

const run = (ev = event()) => claimEvaluationService({ event: ev, formAssignmentId: "fa1", uid: "u-1" });

beforeEach(() => {
    vi.clearAllMocks();
    state.assignment = assignment();
    state.fresh = null;
    state.existingEvaluation = null;
    state.project = { name: "Projeto Solar", isPublished: true, groupMembers: [] };
    state.form = { status: "published" };
    state.pushResult = {};
    state.createError = null;
    state.latestRound = 0;
    calls.push.mockImplementation(async () => state.pushResult);
    calls.create.mockImplementation(async (payload: any) => {
        if (state.createError) throw state.createError;
        return { _id: "ev-new", ...payload };
    });
});

describe("claimEvaluationService", () => {
    it("vínculo aberto: entra na lista, cria a avaliação no round 1 e avisa o live", async () => {
        const result = await run();

        expect(result.created).toBe(true);
        expect(calls.push).toHaveBeenCalledTimes(1);
        expect(calls.push.mock.calls[0][2]).toBe(10);
        expect(calls.create).toHaveBeenCalledTimes(1);
        expect(calls.create.mock.calls[0][0]).toMatchObject({ round: 1 });
        expect(calls.notify).toHaveBeenCalledWith(expect.objectContaining({ kind: "evaluation-claimed", subType: "evaluation_claimed" }));
    });

    it("usa o round vigente quando já existem rounds", async () => {
        state.latestRound = 2;
        await run();
        expect(calls.create.mock.calls[0][0]).toMatchObject({ round: 2 });
    });

    it("é idempotente: avaliação já existente volta sem criar nem ocupar vaga", async () => {
        state.existingEvaluation = { _id: "ev-old", status: "in_progress" };
        const result = await run();

        expect(result).toMatchObject({ created: false, evaluation: { id: "ev-old" } });
        expect(calls.push).not.toHaveBeenCalled();
        expect(calls.create).not.toHaveBeenCalled();
        expect(calls.notify).not.toHaveBeenCalled();
    });

    it("cargo sem canGrade: 403 e nada é gravado", async () => {
        const ev = event({ settings: { roles: { avaliador: { canGrade: false } } } });
        await expect(run(ev)).rejects.toMatchObject({ statusCode: 403, code: "INSUFFICIENT_EVENT_PERMISSION" });
        expect(calls.push).not.toHaveBeenCalled();
        expect(calls.create).not.toHaveBeenCalled();
    });

    it("não membro do evento: 403", async () => {
        await expect(run(event({ members: [] }))).rejects.toMatchObject({ statusCode: 403 });
    });

    it("vínculo restrito e fora da lista: 409 ASSIGNMENT_NOT_OPEN", async () => {
        state.assignment = assignment({ accessMode: "restricted" });
        await expect(run()).rejects.toMatchObject({ statusCode: 409, code: "ASSIGNMENT_NOT_OPEN" });
        expect(calls.push).not.toHaveBeenCalled();
    });

    it("designado sem avaliação (round novo): cria sem pedir vaga", async () => {
        state.assignment = assignment({ accessMode: "restricted", gradedEvaluators: [{ userId: USER_ID }] });
        const result = await run();

        expect(result.created).toBe(true);
        expect(calls.push).not.toHaveBeenCalled();
        expect(calls.create).toHaveBeenCalledTimes(1);
    });

    it("evento fora de andamento: 409", async () => {
        await expect(run(event({ status: "upcoming" }))).rejects.toMatchObject({ statusCode: 409, code: "EVENT_NOT_IN_PROGRESS" });
    });

    it("projeto não publicado: 409", async () => {
        state.project = { name: "Projeto Solar", isPublished: false, groupMembers: [] };
        await expect(run()).rejects.toMatchObject({ statusCode: 409, code: "PROJECT_NOT_PUBLISHED" });
    });

    it("lotado já na leitura: 409 OPEN_ASSIGNMENT_FULL sem tentar entrar", async () => {
        state.assignment = assignment({ openEvaluatorsLimit: 2, gradedEvaluators: [{ userId: "a" }, { userId: "b" }] });
        await expect(run()).rejects.toMatchObject({ code: "OPEN_ASSIGNMENT_FULL" });
        expect(calls.push).not.toHaveBeenCalled();
    });

    it("perdeu a corrida da última vaga: 409 OPEN_ASSIGNMENT_FULL", async () => {
        state.pushResult = null;
        state.fresh = assignment({ gradedEvaluators: Array.from({ length: 10 }, (_, i) => ({ userId: `x${i}` })) });
        await expect(run()).rejects.toMatchObject({ statusCode: 409, code: "OPEN_ASSIGNMENT_FULL" });
        expect(calls.create).not.toHaveBeenCalled();
    });

    it("dois cliques simultâneos do mesmo usuário: o segundo segue e recupera a avaliação", async () => {
        state.pushResult = null;
        state.fresh = assignment({ gradedEvaluators: [{ userId: USER_ID }] });
        state.createError = { code: 11000 };
        state.existingEvaluation = null;
        const model = (await import("../models/evaluation.model")).EvaluationModel.findOne as any;
        model.mockImplementationOnce(() => ({ lean: async () => null })).mockImplementationOnce(() => ({ lean: async () => ({ _id: "ev-dup" }) }));

        const result = await run();
        expect(result).toMatchObject({ created: false, evaluation: { id: "ev-dup" } });
        expect(calls.pull).not.toHaveBeenCalled();
    });

    it("falha ao criar a avaliação: tira o avaliador que acabou de entrar", async () => {
        state.createError = new Error("mongo caiu");
        await expect(run()).rejects.toThrow("mongo caiu");
        expect(calls.pull).toHaveBeenCalledWith(["fa1"], USER_ID);
    });

    it("conflito de interesse barra antes de ocupar vaga", async () => {
        calls.conflict.mockRejectedValueOnce(Object.assign(new Error("conflito"), { statusCode: 400, code: "EVALUATOR_IS_PROJECT_MEMBER" }));
        await expect(run()).rejects.toMatchObject({ code: "EVALUATOR_IS_PROJECT_MEMBER" });
        expect(calls.push).not.toHaveBeenCalled();
    });
});
