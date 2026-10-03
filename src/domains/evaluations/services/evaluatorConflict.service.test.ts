import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Conflito de interesse com o Mongo SUBSTITUÍDO: prova o lote (2 consultas, não 1 por avaliador), o casamento por
 * e-mail e os erros (400 ao atribuir, 409 ao enviar). A lógica de casamento em si está em evaluatorConflict.helper.test.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const [P1, P2] = [OID(1), OID(2)];
const [U1, U2, U3] = [OID(11), OID(12), OID(13)];

const state = vi.hoisted(() => ({
  projects: [] as any[],
  project: null as any,
  users: [] as any[],
  projectFindCalls: 0,
  userFindFilters: [] as any[],
}));

const chain = (value: unknown) => ({ select: () => ({ lean: () => ({ exec: async () => value }) }) });

vi.mock("@domains/projects/models/project.model", () => ({
  ProjectModel: {
    find: vi.fn(() => {
      state.projectFindCalls += 1;
      return chain(state.projects);
    }),
    findById: vi.fn(() => chain(state.project)),
  },
}));
vi.mock("@domains/users/models/user.model", () => ({
  UserModel: {
    find: vi.fn((filter: unknown) => {
      state.userFindFilters.push(filter);
      return chain(state.users);
    }),
  },
}));

import { assertEvaluatorNotInProjectGroup, assertEvaluatorsNotInProjectGroup, loadConflictedPairs } from "./evaluatorConflict.service";

beforeEach(() => {
  state.projects = [];
  state.project = null;
  state.users = [];
  state.projectFindCalls = 0;
  state.userFindFilters = [];
});

describe("loadConflictedPairs", () => {
  it("devolve só os pares projeto×avaliador cujo e-mail está no grupo daquele projeto — em 2 consultas", async () => {
    state.projects = [
      { _id: P1, groupMembers: [{ email: "Aluno1@escola.com" }] },
      { _id: P2, groupMembers: [{ email: "aluno2@escola.com" }] },
    ];
    state.users = [
      { _id: U1, email: "aluno1@escola.com" },
      { _id: U2, email: "aluno2@escola.com" },
      { _id: U3, email: "livre@escola.com" },
    ];

    const conflicts = await loadConflictedPairs([
      { projectId: P1, gradedEvaluators: [{ userId: U1 }, { userId: U2 }, { userId: U3 }] },
      { projectId: P2, gradedEvaluators: [{ userId: U1 }, { userId: U2 }] },
    ]);

    expect([...conflicts].sort()).toEqual([`${P1}:${U1}`, `${P2}:${U2}`].sort());
    expect(state.projectFindCalls).toBe(1);
    expect(state.userFindFilters).toHaveLength(1);
    expect(state.userFindFilters[0]._id.$in.sort()).toEqual([U1, U2, U3]); // deduplicado
  });

  it("sem vínculos ou sem avaliadores não consulta nada", async () => {
    expect((await loadConflictedPairs([])).size).toBe(0);
    expect((await loadConflictedPairs([{ projectId: P1, gradedEvaluators: [] }, { projectId: P2 }])).size).toBe(0);
    expect(state.projectFindCalls).toBe(0);
    expect(state.userFindFilters).toHaveLength(0);
  });

  it("avaliador sem e-mail cadastrado nunca conflita", async () => {
    state.projects = [{ _id: P1, groupMembers: [{ email: "aluno@escola.com" }] }];
    state.users = [{ _id: U1 }, { _id: U2, email: null }];

    expect((await loadConflictedPairs([{ projectId: P1, gradedEvaluators: [{ userId: U1 }, { userId: U2 }] }])).size).toBe(0);
  });

  it("ids malformados são descartados antes da consulta (um CastError derrubaria o lote inteiro)", async () => {
    state.projects = [{ _id: P1, groupMembers: [{ email: "aluno@escola.com" }] }];
    state.users = [{ _id: U1, email: "aluno@escola.com" }];

    const conflicts = await loadConflictedPairs([{ projectId: P1, gradedEvaluators: [{ userId: U1 }, { userId: "lixo" }, { userId: "" }] }]);

    expect([...conflicts]).toEqual([`${P1}:${U1}`]);
    expect(state.userFindFilters[0]._id.$in).toEqual([U1]);
  });

  it("só ids malformados ⇒ nenhuma consulta de usuário/projeto relevante e nenhum conflito", async () => {
    const conflicts = await loadConflictedPairs([{ projectId: "p1", gradedEvaluators: [{ userId: "u1" }] }]);

    expect(conflicts.size).toBe(0);
  });
});

describe("assertEvaluatorsNotInProjectGroup (ao atribuir)", () => {
  const project = { name: "Horta Solar", groupMembers: [{ email: "Aluno@Escola.com" }, { email: "outra@escola.com" }] };

  it("1 conflito ⇒ 400 EVALUATOR_IS_PROJECT_MEMBER com o nome e o projeto", async () => {
    state.users = [
      { _id: U1, email: "aluno@escola.com" },
      { _id: U2, email: "livre@escola.com" },
    ];

    await expect(
      assertEvaluatorsNotInProjectGroup(project, [
        { userId: U1, name: "Ana Souza" },
        { userId: U2, name: "Bia Lima" },
      ]),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "EVALUATOR_IS_PROJECT_MEMBER",
      message: expect.stringContaining("Ana Souza é integrante do grupo do projeto \"Horta Solar\""),
      details: { evaluators: [{ id: U1, name: "Ana Souza" }] },
    });
  });

  it("vários conflitos ⇒ mensagem no plural listando todos", async () => {
    state.users = [
      { _id: U1, email: "aluno@escola.com" },
      { _id: U2, email: "outra@escola.com" },
    ];

    await expect(
      assertEvaluatorsNotInProjectGroup(project, [
        { userId: U1, name: "Ana" },
        { userId: U2, name: "Bia" },
      ]),
    ).rejects.toMatchObject({
      message: expect.stringContaining("Ana, Bia são integrantes"),
      details: { evaluators: [{ id: U1, name: "Ana" }, { id: U2, name: "Bia" }] },
    });
  });

  it("sem conflito passa", async () => {
    state.users = [{ _id: U2, email: "livre@escola.com" }];

    await expect(assertEvaluatorsNotInProjectGroup(project, [{ userId: U2, name: "Bia" }])).resolves.toBeUndefined();
  });

  it("grupo sem nenhum e-mail ou lista vazia de avaliadores ⇒ passa SEM consultar usuários", async () => {
    await expect(assertEvaluatorsNotInProjectGroup({ groupMembers: [{ email: null }, {}] }, [{ userId: U1, name: "Ana" }])).resolves.toBeUndefined();
    await expect(assertEvaluatorsNotInProjectGroup(project, [])).resolves.toBeUndefined();
    await expect(assertEvaluatorsNotInProjectGroup({}, [{ userId: U1, name: "Ana" }])).resolves.toBeUndefined();
    expect(state.userFindFilters).toHaveLength(0);
  });
});

describe("assertEvaluatorNotInProjectGroup (no envio)", () => {
  it("integrante do grupo ⇒ 409 EVALUATOR_IS_PROJECT_MEMBER", async () => {
    state.project = { name: "Horta", groupMembers: [{ email: "aluno@escola.com" }] };
    state.users = [{ _id: U1, email: "ALUNO@escola.com" }];

    await expect(assertEvaluatorNotInProjectGroup(P1, U1)).rejects.toMatchObject({ statusCode: 409, code: "EVALUATOR_IS_PROJECT_MEMBER" });
  });

  it("fora do grupo, projeto inexistente ou avaliador sem e-mail ⇒ passa", async () => {
    state.project = { name: "Horta", groupMembers: [{ email: "aluno@escola.com" }] };
    state.users = [{ _id: U1, email: "livre@escola.com" }];
    await expect(assertEvaluatorNotInProjectGroup(P1, U1)).resolves.toBeUndefined();

    state.project = null;
    await expect(assertEvaluatorNotInProjectGroup(P1, U1)).resolves.toBeUndefined();

    state.project = { groupMembers: [{ email: "aluno@escola.com" }] };
    state.users = [{ _id: U1 }];
    await expect(assertEvaluatorNotInProjectGroup(P1, U1)).resolves.toBeUndefined();
  });
});
