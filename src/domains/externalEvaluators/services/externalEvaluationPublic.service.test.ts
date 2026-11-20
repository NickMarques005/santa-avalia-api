import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateOpaqueToken } from "@utils/helpers/token/opaqueToken.helper";

/** API pública do externo (X3) com Mongo/Redis substituídos: token, freio por IP, contexto, alvo, conflito, criação. */

const ids = vi.hoisted(() => ({
    event: "64b000000000000000000001",
    invite: "64b0000000000000000000e1",
    projA: "64b0000000000000000000a1",
    projB: "64b0000000000000000000b1",
    form1: "64b0000000000000000000f1",
    assignment: "64b0000000000000000000d1",
}));

const state = vi.hoisted(() => ({
    invite: null as any,
    event: null as any,
    pairs: [] as any[],
    evaluation: null as any,
    ownEvaluation: null as any,
    account: null as any,
    failures: 0,
    form: null as any,
}));
const calls = vi.hoisted(() => ({
    consume: vi.fn(async () => undefined),
    createEvaluation: vi.fn(),
    save: vi.fn(async (_doc: any, _ctx: any, input: any) => ({ id: "ev1", status: "in_progress", answers: input.answers ?? [] })),
    submit: vi.fn(async () => ({ id: "ev1", status: "completed", answers: [] })),
    editable: vi.fn(async () => ({ startedLate: false })),
}));

const q = <T>(value: () => T) => {
    const chain: any = { select: () => chain, lean: () => chain, collation: () => chain, exec: async () => value() };
    return chain;
};

vi.mock("@resources/rateLimiter/rateLimiter.config", () => ({
    getRateLimiter: () => ({ get: async () => ({ consumedPoints: state.failures }), consume: calls.consume }),
}));
vi.mock("../models/externalEvaluatorInvite.model", () => ({
    ExternalEvaluatorInviteModel: { findOne: vi.fn(() => q(() => state.invite)), updateOne: vi.fn(async () => undefined) },
}));
vi.mock("./externalInvite.service", async () => {
    const actual = await vi.importActual<any>("./externalInvite.service");
    return {
        deriveInviteStatus: actual.deriveInviteStatus,
        pairKey: actual.pairKey,
        resolveInviteTargets: actual.resolveInviteTargets,
        loadEventInvitePairs: vi.fn(async () => state.pairs),
        loadPresentationInvitePairs: vi.fn(async () => state.pairs),
    };
});
vi.mock("@domains/evaluations/models/evaluation.model", () => ({
    EvaluationModel: {
        // Com conta, a 1ª busca é pela avaliação da conta (`evaluatorId`); a 2ª, pela anônima do convite.
        findOne: vi.fn((filter: any) => q(() => (filter?.evaluatorId ? state.ownEvaluation : state.evaluation))),
        find: vi.fn(() => q(() => [])),
        create: calls.createEvaluation,
    },
}));
vi.mock("@domains/evaluations/services/evaluation.service", async () => {
    const actual = await vi.importActual<any>("@domains/evaluations/services/evaluation.service");
    return {
        withoutFileUploadQuestions: actual.withoutFileUploadQuestions,
        assertEvaluationEditable: calls.editable,
        saveEvaluationAnswers: calls.save,
        submitEvaluationAnswers: calls.submit,
    };
});
vi.mock("@domains/events/models/event.model", () => ({ AcademicEventModel: { findById: vi.fn(() => q(() => state.event)) } }));
vi.mock("@domains/presentations/models/presentation.model", () => ({ PresentationModel: { findById: vi.fn() } }));
vi.mock("@domains/presentations/models/presentation-project.model", () => ({ PresentationProjectModel: { find: vi.fn() } }));
vi.mock("@domains/projects/models/project.model", () => ({ ProjectModel: { find: vi.fn(() => q(() => [{ _id: ids.projB, name: "B" }])) } }));
vi.mock("@domains/formAssignments/models/formAssignment.model", () => ({
    FormAssignmentModel: { findOne: vi.fn(() => q(() => ({ _id: ids.assignment }))) },
}));
vi.mock("@domains/forms/models/form.model", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@domains/forms/models/form.model")>()),
    FormModel: { findById: vi.fn(() => q(() => state.form)), find: vi.fn(() => q(() => [])) },
}));
vi.mock("@domains/users/models/user.model", () => ({ UserModel: { findOne: vi.fn(() => q(() => state.account)) } }));
vi.mock("@domains/forms/services/formVideoPlayback.service", () => ({ getFormVideoPlayback: vi.fn(() => ({ url: "signed" })) }));

import {
    getExternalInviteOverviewService,
    getExternalTargetService,
    saveExternalDraftService,
} from "./externalEvaluationPublic.service";

const { token } = generateOpaqueToken();
const activeInvite = (over: Record<string, unknown> = {}) => ({
    _id: ids.invite,
    contextType: "event",
    eventId: ids.event,
    name: "Carlos",
    email: "carlos@ex.com",
    status: "active",
    expiresAt: null,
    targets: [],
    ...over,
});

beforeEach(() => {
    state.invite = activeInvite();
    state.event = { _id: ids.event, name: "Feira", status: "in_progress", isArchived: false };
    state.pairs = [
        { projectId: ids.projA, projectName: "A", formId: ids.form1, groupMembers: [{ email: "carlos@ex.com" }] },
        { projectId: ids.projB, projectName: "B", formId: ids.form1, groupMembers: [] },
    ];
    state.evaluation = null;
    state.ownEvaluation = null;
    state.account = null;
    state.failures = 0;
    state.form = {
        _id: ids.form1,
        title: "Ficha",
        sections: [{ content: [{ type: "question", id: "q1", questionType: "text" }, { type: "question", id: "q2", questionType: "file_upload" }] }],
    };
    calls.consume.mockClear();
    calls.createEvaluation.mockReset().mockImplementation(async (doc: any) => ({ _id: "ev1", ...doc }));
    calls.save.mockClear();
});

describe("token", () => {
    it("token malformado = 404 genérico e conta 1 falha do IP", async () => {
        await expect(getExternalInviteOverviewService("nao-e-token", "1.1.1.1")).rejects.toThrow(/inválido ou expirado/);
        expect(calls.consume).toHaveBeenCalledWith("ip:1.1.1.1");
    });

    it("revogado e vencido = mesmo 404 genérico", async () => {
        state.invite = activeInvite({ status: "revoked" });
        await expect(getExternalInviteOverviewService(token, "ip")).rejects.toThrow(/inválido ou expirado/);
        state.invite = activeInvite({ expiresAt: new Date(Date.now() - 1000) });
        await expect(getExternalInviteOverviewService(token, "ip")).rejects.toThrow(/inválido ou expirado/);
        expect(calls.consume).toHaveBeenCalledTimes(2);
    });

    it("10 falhas no IP = 429 antes de olhar o token", async () => {
        state.failures = 10;
        await expect(getExternalInviteOverviewService(token, "ip")).rejects.toMatchObject({ statusCode: 429 });
    });
});

describe("contexto e alvos", () => {
    it("a lista tira o projeto em que o convidado integra o grupo", async () => {
        const overview = await getExternalInviteOverviewService(token, "ip");
        expect(overview.targets.map((t: any) => t.projectId)).toEqual([ids.projB]);
        expect(overview.context.blocked).toBeNull();
    });

    it("evento encerrado: lista avisa; abrir o alvo = 409 EXTERNAL_CONTEXT_CLOSED", async () => {
        state.event.status = "closed";
        const overview = await getExternalInviteOverviewService(token, "ip");
        expect(overview.context.blocked?.code).toBe("EXTERNAL_CONTEXT_CLOSED");
        await expect(getExternalTargetService(token, "ip", ids.projB, ids.form1)).rejects.toMatchObject({ code: "EXTERNAL_CONTEXT_CLOSED" });
    });

    it("alvo em conflito ou fora da seleção = 404", async () => {
        await expect(getExternalTargetService(token, "ip", ids.projA, ids.form1)).rejects.toThrow(/não está liberado/);
        state.invite = activeInvite({ targets: [{ projectId: ids.projA, formId: ids.form1 }] });
        await expect(getExternalTargetService(token, "ip", ids.projB, ids.form1)).rejects.toThrow(/não está liberado/);
    });

    it("o form entregue ao externo não tem pergunta de upload", async () => {
        const target = await getExternalTargetService(token, "ip", ids.projB, ids.form1);
        const questionTypes = target.form.sections.flatMap((s: any) => s.content.map((c: any) => c.questionType));
        expect(questionTypes).toEqual(["text"]);
        expect(target.evaluation).toBeNull();
        expect(target.edit.allowed).toBe(true);
    });
});

describe("autosave", () => {
    it("1º salvamento cria a avaliação com identidade externa no vínculo do par e descarta resposta de arquivo", async () => {
        const answers = [
            { questionId: "q1", sectionId: "s", questionType: "text", answer: "ok" },
            { questionId: "q2", sectionId: "s", questionType: "file_upload", answer: ["x"] },
        ];
        await saveExternalDraftService(token, "ip", ids.projB, ids.form1, { answers } as any);

        const created = calls.createEvaluation.mock.calls[0][0];
        expect(created.evaluatorId).toBeNull();
        expect(created.external).toEqual({ inviteId: ids.invite, name: "Carlos", email: "carlos@ex.com" });
        expect(created.formAssignmentId).toBe(ids.assignment);
        expect(calls.editable).toHaveBeenCalledWith(expect.anything(), { external: true });

        const [, ctx, input] = calls.save.mock.calls[0];
        expect(ctx.actor).toEqual({ externalName: "Carlos" });
        expect(input.answers.map((a: any) => a.questionId)).toEqual(["q1"]);
    });

    it("com rascunho existente não cria outra avaliação", async () => {
        state.evaluation = { _id: "ev1", status: "in_progress" };
        await saveExternalDraftService(token, "ip", ids.projB, ids.form1, { generalFeedback: "x" } as any);
        expect(calls.createEvaluation).not.toHaveBeenCalled();
    });
});

describe("convite para quem tem conta (PLANO_CONVITE_AVALIACAO_V2, Parte B)", () => {
    const userId = "64b0000000000000000000c1";
    beforeEach(() => {
        state.account = { _id: userId, uid: "uid-carlos", name: "Carlos Conta" };
    });

    it("sem login: lista vazia com e-mail mascarado; abrir/salvar = 403 EXTERNAL_LOGIN_REQUIRED", async () => {
        const overview = await getExternalInviteOverviewService(token, "ip", null);
        expect(overview.identity).toEqual({ mode: "account", status: "login_required", maskedEmail: "c***@ex.com" });
        expect(overview.targets).toEqual([]);
        await expect(getExternalTargetService(token, "ip", ids.projB, ids.form1, null)).rejects.toMatchObject({ code: "EXTERNAL_LOGIN_REQUIRED" });
        await expect(saveExternalDraftService(token, "ip", ids.projB, ids.form1, {} as any, null)).rejects.toMatchObject({ statusCode: 403 });
        expect(calls.createEvaluation).not.toHaveBeenCalled();
    });

    it("logado com outra conta = 403 EXTERNAL_WRONG_ACCOUNT", async () => {
        await expect(getExternalTargetService(token, "ip", ids.projB, ids.form1, "outro-uid")).rejects.toMatchObject({ code: "EXTERNAL_WRONG_ACCOUNT" });
    });

    it("conta certa: cria a avaliação NA conta, com origem do convite, e salva como o User", async () => {
        await saveExternalDraftService(token, "ip", ids.projB, ids.form1, { answers: [] } as any, "uid-carlos");
        const created = calls.createEvaluation.mock.calls[0][0];
        expect(created.evaluatorId).toBe(userId);
        expect(created.external).toBeNull();
        expect(created.invite).toEqual({ inviteId: ids.invite, name: "Carlos Conta" });
        expect(calls.save.mock.calls[0][1].actor).toEqual({ uid: "uid-carlos" });
    });

    it("anônima antiga do convite vira da conta (mesmo documento, sem criar outra)", async () => {
        const doc: any = { _id: "ev-old", evaluatorId: null, external: { inviteId: ids.invite }, save: vi.fn(async () => undefined) };
        state.evaluation = doc;
        await saveExternalDraftService(token, "ip", ids.projB, ids.form1, { answers: [] } as any, "uid-carlos");
        expect(calls.createEvaluation).not.toHaveBeenCalled();
        expect(doc.evaluatorId).toBe(userId);
        expect(doc.external).toBeNull();
        expect(doc.invite).toEqual({ inviteId: ids.invite, name: "Carlos Conta" });
        expect(doc.save).toHaveBeenCalled();
    });

    it("avaliação designada da conta no par: lista aponta para o app; abrir/salvar pelo link = 409 EXTERNAL_USE_APP", async () => {
        state.ownEvaluation = { _id: "ev-reg", evaluatorId: userId, invite: null, status: "in_progress" };
        const { EvaluationModel } = await import("@domains/evaluations/models/evaluation.model");
        vi.mocked(EvaluationModel.find).mockReturnValueOnce(
            q(() => [{ _id: "ev-reg", projectId: ids.projB, formId: ids.form1, status: "in_progress", evaluatorId: userId, invite: null }]) as any,
        );
        const overview = await getExternalInviteOverviewService(token, "ip", "uid-carlos");
        expect(overview.targets[0].appEvaluationId).toBe("ev-reg");
        await expect(getExternalTargetService(token, "ip", ids.projB, ids.form1, "uid-carlos")).rejects.toMatchObject({ code: "EXTERNAL_USE_APP" });
        await expect(saveExternalDraftService(token, "ip", ids.projB, ids.form1, {} as any, "uid-carlos")).rejects.toMatchObject({ code: "EXTERNAL_USE_APP" });
        expect(calls.save).not.toHaveBeenCalled();
    });
});
