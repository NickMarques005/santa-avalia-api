import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, HttpError } from "@utils/errors";

/**
 * Remoção segura de sessão desatualizada e "colar" (motor do copiar/colar e do sincronizar), com Mongo SUBSTITUÍDO
 * por repositórios em memória. Provam as regras: só órfã é removível; designação exige `discardAssignments`;
 * campo nulo na origem não limpa o destino; designação é MOVIDA (só as que ainda estão na origem); a origem só some
 * por último e nunca arrasta designação que sobrou sem confirmação.
 */

const OID = (n: number) => n.toString(16).padStart(24, "0");
const EV = OID(1);
const OTHER_EV = OID(2);
const SRC = OID(10); // desatualizada
const DST = OID(11); // atual, em branco
const DST_FULL = OID(12); // atual, com dados
const OTHER_EV_SESSION = OID(13);
const FA1 = OID(21);
const FA2 = OID(22);
const FA3 = OID(23);

interface SessionRow {
  _id: string;
  eventId: string;
  slotId: string;
  date: string;
  startsAt: Date;
  endsAt: Date;
  title: string | null;
  description: string | null;
  location: string | null;
  isVirtual: boolean | null;
  orphaned: boolean;
}
interface AssignmentRow {
  formAssignmentId: string;
  eventSessionId: string;
  eventId: string;
}

const state = vi.hoisted(() => ({
  sessions: new Map<string, any>(),
  assignments: [] as any[],
  findPagedArgs: null as any,
  emitted: [] as Array<{ subType: string; resourceId: string }>,
}));

vi.mock("../repositories/eventSession.repository", () => ({
  EventSessionRepository: {
    findById: vi.fn(async (id: string) => state.sessions.get(id) ?? null),
    updateById: vi.fn(async (id: string, updates: Record<string, unknown>) => {
      const row = state.sessions.get(id);
      if (!row) return null;
      Object.assign(row, updates);
      return row;
    }),
    deleteById: vi.fn(async (id: string) => state.sessions.delete(id)),
    findPaged: vi.fn(async (args: unknown) => {
      state.findPagedArgs = args;
      return { items: [], total: 0, page: 1, limit: 20, totalPages: 0, counts: {} };
    }),
  },
}));

vi.mock("../repositories/projectSessionAssignment.repository", () => ({
  ProjectSessionAssignmentRepository: {
    countByEventSessionId: vi.fn(
      async (sessionId: string) => state.assignments.filter((a) => a.eventSessionId === String(sessionId)).length,
    ),
    deleteByEventSessionIds: vi.fn(async (ids: string[]) => {
      const set = new Set(ids.map(String));
      state.assignments = state.assignments.filter((a) => !set.has(a.eventSessionId));
    }),
    move: vi.fn(
      async (opts: { eventId: string; fromSessionId: string; toSessionId: string; formAssignmentIds?: string[] }) => {
        const wanted = opts.formAssignmentIds ? new Set(opts.formAssignmentIds) : null;
        const moved = state.assignments.filter(
          (a) =>
            a.eventId === opts.eventId &&
            a.eventSessionId === opts.fromSessionId &&
            (!wanted || wanted.has(a.formAssignmentId)),
        );
        moved.forEach((a) => (a.eventSessionId = opts.toSessionId));
        return moved.map((a) => a.formAssignmentId);
      },
    ),
  },
}));

vi.mock("@domains/formAssignments/repositories/formAssignment.repository", () => ({
  FormAssignmentRepository: {},
}));

vi.mock("@domains/events/helpers/emitResourceSocket.helper", () => ({
  emitResourceSocket: vi.fn((_eventId: string, _type: string, subType: string, resourceId: string) => {
    state.emitted.push({ subType, resourceId });
  }),
}));

import { EventSessionService } from "./eventSession.service";

const session = (id: string, overrides: Partial<SessionRow> = {}): SessionRow => ({
  _id: id,
  eventId: EV,
  slotId: "slot-1",
  date: "2026-10-10",
  startsAt: new Date("2026-10-10T12:00:00Z"),
  endsAt: new Date("2026-10-10T14:00:00Z"),
  title: null,
  description: null,
  location: null,
  isVirtual: null,
  orphaned: false,
  ...overrides,
});

const assignment = (formAssignmentId: string, eventSessionId: string, eventId = EV): AssignmentRow => ({
  formAssignmentId,
  eventSessionId,
  eventId,
});

const paste = (overrides: Record<string, unknown> = {}) =>
  EventSessionService.pasteSessionService(
    EV,
    DST,
    {
      sourceSessionId: SRC,
      fields: [],
      assignmentIds: [],
      deleteSource: false,
      discardAssignments: false,
      ...overrides,
    } as any,
    "actor",
  );

const idsOn = (sessionId: string) =>
  state.assignments
    .filter((a) => a.eventSessionId === sessionId)
    .map((a) => a.formAssignmentId)
    .sort();

beforeEach(() => {
  state.sessions = new Map<string, SessionRow>([
    [SRC, session(SRC, { orphaned: true, title: "Abertura", location: "Sala 1", date: "2026-09-01" })],
    [DST, session(DST)],
    [DST_FULL, session(DST_FULL, { title: "Já tinha título", location: "Sala 9" })],
    [OTHER_EV_SESSION, session(OTHER_EV_SESSION, { eventId: OTHER_EV })],
  ]);
  state.assignments = [assignment(FA1, SRC), assignment(FA2, SRC), assignment(FA3, DST_FULL)];
  state.findPagedArgs = null;
  state.emitted = [];
});

describe("listSessionsService", () => {
  it("repassa o filtro orphaned ao repositório", async () => {
    await EventSessionService.listSessionsService(EV, 1, 20, undefined, undefined, true);
    expect(state.findPagedArgs.orphaned).toBe(true);
    await EventSessionService.listSessionsService(EV, 1, 20, undefined, undefined, false);
    expect(state.findPagedArgs.orphaned).toBe(false);
  });
});

describe("deleteSessionService", () => {
  it("recusa sessão que não é desatualizada", async () => {
    await expect(EventSessionService.deleteSessionService(EV, DST)).rejects.toBeInstanceOf(ConflictError);
    expect(state.sessions.has(DST)).toBe(true);
  });

  it("remove órfã sem designações", async () => {
    state.assignments = [];
    await EventSessionService.deleteSessionService(EV, SRC);
    expect(state.sessions.has(SRC)).toBe(false);
  });

  it("com designações: 409 SESSION_HAS_ASSIGNMENTS com a contagem e nada é apagado", async () => {
    const err = await EventSessionService.deleteSessionService(EV, SRC).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.code).toBe("SESSION_HAS_ASSIGNMENTS");
    expect(err.details).toEqual({ count: 2 });
    expect(state.sessions.has(SRC)).toBe(true);
    expect(idsOn(SRC)).toEqual([FA1, FA2].sort());
  });

  it("com discardAssignments: remove a sessão e desvincula os itens", async () => {
    await EventSessionService.deleteSessionService(EV, SRC, "actor", { discardAssignments: true });
    expect(state.sessions.has(SRC)).toBe(false);
    expect(idsOn(SRC)).toEqual([]);
    expect(idsOn(DST_FULL)).toEqual([FA3]); // designações de outras sessões intactas
  });

  it("não enxerga sessão de outro evento (404)", async () => {
    const err = await EventSessionService.deleteSessionService(EV, OTHER_EV_SESSION).catch((e) => e);
    expect((err as HttpError).statusCode).toBe(404);
  });
});

describe("pasteSessionService — campos", () => {
  it("copia só os campos escolhidos que a origem tem", async () => {
    const result = await paste({ fields: ["title", "location"] });
    expect(state.sessions.get(DST)).toMatchObject({ title: "Abertura", location: "Sala 1" });
    expect(result.session.title).toBe("Abertura");
    expect(result.movedAssignmentIds).toEqual([]);
    expect(result.sourceDeleted).toBe(false);
  });

  it("campo escolhido mas nulo na origem NÃO limpa o do destino", async () => {
    const result = await EventSessionService.pasteSessionService(
      EV,
      DST_FULL,
      { sourceSessionId: SRC, fields: ["title", "description"], assignmentIds: [], deleteSource: false, discardAssignments: false } as any,
    );
    expect(state.sessions.get(DST_FULL)).toMatchObject({ title: "Abertura", description: null, location: "Sala 9" });
    expect(result.session.location).toBe("Sala 9");
  });

  it("não copia campo que não foi escolhido", async () => {
    await paste({ fields: ["title"] });
    expect(state.sessions.get(DST)?.location).toBeNull();
  });
});

describe("pasteSessionService — designações (movidas, não copiadas)", () => {
  it("move só os ids pedidos; os demais ficam na origem", async () => {
    const result = await paste({ assignmentIds: [FA1] });
    expect(result.movedAssignmentIds).toEqual([FA1]);
    expect(idsOn(DST)).toEqual([FA1]);
    expect(idsOn(SRC)).toEqual([FA2]);
  });

  it("ignora (sem erro) ids que não estão mais na origem", async () => {
    const result = await paste({ assignmentIds: [FA1, FA3] }); // FA3 está em outra sessão
    expect(result.movedAssignmentIds).toEqual([FA1]);
    expect(idsOn(DST_FULL)).toEqual([FA3]);
  });

  it('"all" move tudo que a origem tem', async () => {
    const result = await paste({ assignmentIds: "all" });
    expect(result.movedAssignmentIds.sort()).toEqual([FA1, FA2].sort());
    expect(idsOn(SRC)).toEqual([]);
  });

  it("mantém as designações que o destino já tinha (merge)", async () => {
    await EventSessionService.pasteSessionService(
      EV,
      DST_FULL,
      { sourceSessionId: SRC, fields: [], assignmentIds: "all", deleteSource: false, discardAssignments: false } as any,
    );
    expect(idsOn(DST_FULL)).toEqual([FA1, FA2, FA3].sort());
  });

  it("emite socket de designação para destino e origem", async () => {
    await paste({ assignmentIds: [FA1] });
    const changed = state.emitted.filter((e) => e.subType === "session_assignment_changed").map((e) => e.resourceId);
    expect(changed.sort()).toEqual([DST, SRC].sort());
  });
});

describe("pasteSessionService — remover a origem", () => {
  it("remove a desatualizada quando todas as designações foram movidas (sincronizar)", async () => {
    const result = await paste({
      fields: ["title", "description", "location", "isVirtual"],
      assignmentIds: "all",
      deleteSource: true,
    });
    expect(result.sourceDeleted).toBe(true);
    expect(result.remainingAssignments).toBe(0);
    expect(state.sessions.has(SRC)).toBe(false);
    expect(idsOn(DST).sort()).toEqual([FA1, FA2].sort());
  });

  it("sobrou designação e sem discardAssignments: NÃO apaga a origem e informa quantas sobraram", async () => {
    const result = await paste({ fields: ["title"], assignmentIds: [FA1], deleteSource: true });
    expect(result.sourceDeleted).toBe(false);
    expect(result.remainingAssignments).toBe(1);
    expect(state.sessions.has(SRC)).toBe(true);
    expect(idsOn(SRC)).toEqual([FA2]);
    expect(state.sessions.get(DST)?.title).toBe("Abertura"); // o que foi colado continua colado
  });

  it("com discardAssignments: apaga a origem e desvincula o que sobrou", async () => {
    const result = await paste({ assignmentIds: [FA1], deleteSource: true, discardAssignments: true });
    expect(result.sourceDeleted).toBe(true);
    expect(state.sessions.has(SRC)).toBe(false);
    expect(idsOn(SRC)).toEqual([]);
    expect(idsOn(DST)).toEqual([FA1]);
  });

  it("recusa remover origem que não é desatualizada", async () => {
    state.sessions.get(SRC).orphaned = false;
    await expect(paste({ fields: ["title"], deleteSource: true })).rejects.toBeInstanceOf(ConflictError);
    expect(state.sessions.get(DST)?.title).toBeNull(); // falhou antes de mexer em qualquer coisa
  });
});

describe("pasteSessionService — validações", () => {
  it("origem e destino iguais ⇒ 400", async () => {
    const err = await EventSessionService.pasteSessionService(
      EV,
      SRC,
      { sourceSessionId: SRC, fields: ["title"], assignmentIds: [], deleteSource: false, discardAssignments: false } as any,
    ).catch((e) => e);
    expect((err as HttpError).statusCode).toBe(400);
  });

  it("destino desatualizado ⇒ 409", async () => {
    state.sessions.get(DST).orphaned = true;
    await expect(paste({ fields: ["title"] })).rejects.toBeInstanceOf(ConflictError);
  });

  it("origem de outro evento ⇒ 404 SESSION_SOURCE_NOT_FOUND", async () => {
    const err = await paste({ sourceSessionId: OTHER_EV_SESSION, fields: ["title"] }).catch((e) => e);
    expect((err as HttpError).statusCode).toBe(404);
    expect((err as HttpError).code).toBe("SESSION_SOURCE_NOT_FOUND");
  });

  it("origem inexistente ⇒ 404 SESSION_SOURCE_NOT_FOUND", async () => {
    state.sessions.delete(SRC);
    const err = await paste({ fields: ["title"] }).catch((e) => e);
    expect((err as HttpError).code).toBe("SESSION_SOURCE_NOT_FOUND");
  });

  it("destino de outro evento ⇒ 404 (sem o código da origem)", async () => {
    const err = await EventSessionService.pasteSessionService(
      EV,
      OTHER_EV_SESSION,
      { sourceSessionId: SRC, fields: ["title"], assignmentIds: [], deleteSource: false, discardAssignments: false } as any,
    ).catch((e) => e);
    expect((err as HttpError).statusCode).toBe(404);
    expect((err as HttpError).code).toBeUndefined();
  });
});
