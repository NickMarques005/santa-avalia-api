import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Conflito de interesse na criação/edição de vínculo, com Mongo e efeitos colaterais SUBSTITUÍDOS: prova
 * que o 400 vem ANTES de gravar (criação, lote e edição) e que só a edição de avaliadores consulta o conflito.
 * A lógica de casamento por e-mail está em evaluatorConflict.service.test.ts.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EVENT_ID = OID(1);
const PROJECT_ID = OID(2);
const FORM_ID = OID(3);
const ANA = OID(10);
const BIA = OID(11);

const state = vi.hoisted(() => ({
  conflictFor: new Set<string>(), // userIds que "são do grupo"
  assertCalls: [] as { project: unknown; evaluators: { userId: string; name: string }[] }[],
  created: [] as any[],
  updated: [] as any[],
  project: { _id: "p", name: "Horta Solar", isPublished: false, eventId: "", groupMembers: [{ email: "ana@escola.com" }] } as any,
  existing: null as any,
}));

vi.mock("@domains/evaluations/services/evaluatorConflict.service", async () => {
  const { BadRequestError } = await import("@utils/errors");
  return {
    assertEvaluatorsNotInProjectGroup: vi.fn(async (project: unknown, evaluators: { userId: string; name: string }[]) => {
      state.assertCalls.push({ project, evaluators });
      const hit = evaluators.filter((e) => state.conflictFor.has(e.userId));
      if (hit.length) throw new BadRequestError(`${hit.map((e) => e.name).join(", ")} é integrante do grupo`, "EVALUATOR_IS_PROJECT_MEMBER");
    }),
  };
});

vi.mock("../repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: {
    create: vi.fn(async (payload: any) => {
      state.created.push(payload);
      return { ...payload, _id: OID(100 + state.created.length) };
    }),
    findById: vi.fn(async () => state.existing),
    updateById: vi.fn(async (_id: string, payload: any) => {
      state.updated.push(payload);
      return { ...state.existing, ...payload, _id: OID(100) };
    }),
  },
}));
vi.mock("@domains/eventSessions/repositories/projectSessionAssignment.repository", () => ({ ProjectSessionAssignmentRepository: {} }));
vi.mock("@domains/evaluations/repositories/evaluations.repository", () => ({ EvaluationsRepository: {} }));
vi.mock("@domains/evaluations/services/evaluation.service", () => ({ syncEvaluationsAfterAssignmentEdit: vi.fn() }));
vi.mock("@domains/eventSessions/repositories/eventSession.repository", () => ({ EventSessionRepository: {} }));
vi.mock("@domains/forms/repositories/form.repository", async (importOriginal) => {
  const form = () => ({ _id: FORM_ID, type: "event", eventId: EVENT_ID, title: "Rubrica" });
  return {
    ...(await importOriginal<typeof import("@domains/forms/repositories/form.repository")>()),
    findFormByIdLean: vi.fn(async () => form()),
    findEventFormsByIds: vi.fn(async () => [form()]),
    findFormByIdSelect: vi.fn(async () => ({ title: "Rubrica" })),
    findFormsByIdsSelect: vi.fn(async () => [form()]),
  };
});
vi.mock("@domains/projects/repositories/project.repository", async (importOriginal) => {
  const project = () => ({ ...state.project, _id: PROJECT_ID, eventId: EVENT_ID });
  return {
    ...(await importOriginal<typeof import("@domains/projects/repositories/project.repository")>()),
    findActiveProjectLean: vi.fn(async () => project()),
    findActiveProjectSelect: vi.fn(async () => project()),
    findEventProjectsByIds: vi.fn(async () => [project()]),
    findProjectByIdSelect: vi.fn(async () => ({ name: "Horta Solar" })),
    findProjectsByIdsSelect: vi.fn(async () => [project()]),
    addFormsToProject: vi.fn(async () => undefined),
    removeFormsFromProject: vi.fn(async () => undefined),
  };
});
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: vi.fn(async () => null) }));
vi.mock("@domains/users/repositories/user.repository", () => ({ findUserByUid: vi.fn(async () => null) }));
vi.mock("@domains/activities/services/eventActivity.service", () => ({ recordEventActivity: vi.fn(async () => undefined) }));
vi.mock("@domains/events/helpers/emitResourceSocket.helper", () => ({ emitResourceSocket: vi.fn() }));
vi.mock("@domains/events/services/eventMainTasks.service", () => ({ checkAndNotifyMainTaskProgress: vi.fn() }));
vi.mock("@domains/evaluations/services/consolidation.service", () => ({ refreshEventResultScale: vi.fn(async () => undefined) }));

import { bulkCreateFormAssignmentsService, createFormAssignmentService, updateFormAssignmentService } from "./formAssignment.service";

const members = [
  { id: ANA, uid: "uid-ana", name: "Ana Souza", role: "evaluator" },
  { id: BIA, uid: "uid-bia", name: "Bia Lima", role: "evaluator" },
] as any[];

const baseCreate = (evaluatorIds: string[]) => ({
  eventId: EVENT_ID,
  projectId: PROJECT_ID,
  formId: FORM_ID,
  gradedEvaluators: evaluatorIds.map((userId) => ({ userId })),
  accessMode: "restricted" as const,
  restrictedToSessionPeriod: true,
  eventMembers: members,
  createdBy: "uid-org",
});

beforeEach(() => {
  state.conflictFor = new Set();
  state.assertCalls = [];
  state.created = [];
  state.updated = [];
  state.project = { isPublished: false, name: "Horta Solar", groupMembers: [{ email: "ana@escola.com" }] };
  state.existing = { _id: OID(100), eventId: EVENT_ID, projectId: PROJECT_ID, formId: FORM_ID, gradedEvaluators: [] };
});

describe("criar vínculo", () => {
  it("avaliador do grupo ⇒ 400 EVALUATOR_IS_PROJECT_MEMBER e NADA é gravado", async () => {
    state.conflictFor = new Set([ANA]);

    await expect(createFormAssignmentService(baseCreate([ANA, BIA]))).rejects.toMatchObject({
      statusCode: 400,
      code: "EVALUATOR_IS_PROJECT_MEMBER",
      message: expect.stringContaining("Ana Souza"),
    });
    expect(state.created).toHaveLength(0);
  });

  it("a checagem recebe o projeto (com o grupo) e os avaliadores já resolvidos (id string + nome)", async () => {
    await createFormAssignmentService(baseCreate([BIA]));

    expect(state.assertCalls).toHaveLength(1);
    expect(state.assertCalls[0].project).toMatchObject({ name: "Horta Solar", groupMembers: [{ email: "ana@escola.com" }] });
    expect(state.assertCalls[0].evaluators).toEqual([{ userId: BIA, name: "Bia Lima" }]);
    expect(state.created).toHaveLength(1);
  });

  it("sem conflito cria normalmente", async () => {
    await expect(createFormAssignmentService(baseCreate([ANA, BIA]))).resolves.toBeDefined();
    expect(state.created).toHaveLength(1);
  });
});

describe("criar vínculos em lote", () => {
  it("o item em conflito vai para `failed` com o motivo; os demais são criados", async () => {
    state.conflictFor = new Set([ANA]);

    const result = await bulkCreateFormAssignmentsService(
      [
        { projectId: PROJECT_ID, formId: FORM_ID, gradedEvaluators: [{ userId: ANA }], accessMode: "restricted", restrictedToSessionPeriod: true },
        { projectId: PROJECT_ID, formId: FORM_ID, gradedEvaluators: [{ userId: BIA }], accessMode: "restricted", restrictedToSessionPeriod: true },
      ],
      EVENT_ID,
      members,
      "uid-org",
    );

    expect(result.createdCount).toBe(1);
    expect(result.failed).toEqual([{ projectId: PROJECT_ID, formId: FORM_ID, reason: expect.stringContaining("Ana Souza") }]);
    expect(state.created).toHaveLength(1);
  });
});

describe("editar vínculo", () => {
  it("trocar os avaliadores consulta o conflito e recusa antes de gravar", async () => {
    state.conflictFor = new Set([ANA]);

    await expect(
      updateFormAssignmentService(OID(100), EVENT_ID, { gradedEvaluators: [{ userId: ANA }] }, members, "uid-org"),
    ).rejects.toMatchObject({ statusCode: 400, code: "EVALUATOR_IS_PROJECT_MEMBER" });
    expect(state.updated).toHaveLength(0);
    expect(state.assertCalls).toHaveLength(1);
  });

  it("trocar os avaliadores sem conflito grava", async () => {
    await updateFormAssignmentService(OID(100), EVENT_ID, { gradedEvaluators: [{ userId: BIA }] }, members, "uid-org");

    expect(state.updated).toHaveLength(1);
  });

  it("editar só o peso/modo NÃO consulta o conflito (os avaliadores não mudaram)", async () => {
    state.conflictFor = new Set([ANA, BIA]);

    await updateFormAssignmentService(OID(100), EVENT_ID, { relativeWeight: 50 }, members, "uid-org");

    expect(state.assertCalls).toHaveLength(0);
    expect(state.updated).toHaveLength(1);
  });
});
