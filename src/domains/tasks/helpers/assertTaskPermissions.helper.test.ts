import { describe, expect, it, vi } from "vitest";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";

vi.mock("@domains/events/helpers/loadEventWithMembers.helper", () => ({ getEventWithMembers: vi.fn() }));

import {
  assertCanCreateInEvent,
  assertEventNotArchivedForTask,
  assertTaskEditable,
  assertTaskViewable,
  validateAssigneesAreEventMembers,
} from "./assertTaskPermissions.helper";

const event = {
  members: [
    { id: "oid-org", uid: "org", isOrganizer: true },
    { id: "oid-m", uid: "member", isOrganizer: false },
  ],
} as any;
const personal = { scope: "personal", createdBy: "oid-owner" } as any;
const eventTask = { scope: "event", createdBy: "oid-creator", assignees: [{ id: "oid-assignee" }] } as any;

describe("assertTaskViewable", () => {
  it("tarefa pessoal: só o dono; os outros recebem 404 (não vaza a existência)", () => {
    expect(() => assertTaskViewable(personal, null, "x", "oid-owner")).not.toThrow();
    expect(() => assertTaskViewable(personal, null, "x", "oid-outro")).toThrow(NotFoundError);
    expect(() => assertTaskViewable(personal, null, "x", null)).toThrow(NotFoundError);
  });

  it("tarefa de evento: qualquer membro vê; quem não é membro recebe 404", () => {
    expect(() => assertTaskViewable(eventTask, event, "member", "oid-m")).not.toThrow();
    expect(() => assertTaskViewable(eventTask, event, "estranho", "oid-x")).toThrow(NotFoundError);
  });
});

describe("assertTaskEditable", () => {
  it("tarefa pessoal: só o dono edita", () => {
    expect(() => assertTaskEditable(personal, null, "x", "oid-owner")).not.toThrow();
    expect(() => assertTaskEditable(personal, null, "x", "oid-outro")).toThrow(ForbiddenError);
  });

  it("tarefa de evento: criador, designado ou organizador; membro comum não", () => {
    expect(() => assertTaskEditable(eventTask, event, "member", "oid-creator")).not.toThrow();
    expect(() => assertTaskEditable(eventTask, event, "member", "oid-assignee")).not.toThrow();
    expect(() => assertTaskEditable(eventTask, event, "org", "oid-org")).not.toThrow();
    expect(() => assertTaskEditable(eventTask, event, "member", "oid-m")).toThrow(ForbiddenError);
  });
});

describe("criação e guardas do evento", () => {
  it("só membro cria tarefa no evento; evento inexistente é 404", () => {
    expect(() => assertCanCreateInEvent(event, "member")).not.toThrow();
    expect(() => assertCanCreateInEvent(event, "estranho")).toThrow(ForbiddenError);
    expect(() => assertCanCreateInEvent(null, "member")).toThrow(NotFoundError);
  });

  it("evento arquivado trava edição de tarefas", () => {
    expect(() => assertEventNotArchivedForTask({ isArchived: true } as any)).toThrow(ConflictError);
    expect(() => assertEventNotArchivedForTask(event)).not.toThrow();
    expect(() => assertEventNotArchivedForTask(null)).not.toThrow();
  });

  it("designados precisam ser membros do evento (lista os inválidos)", () => {
    expect(() => validateAssigneesAreEventMembers(event, ["oid-m", "oid-org"])).not.toThrow();
    expect(() => validateAssigneesAreEventMembers(event, ["oid-m", "oid-fora"])).toThrow(BadRequestError);
    expect(() => validateAssigneesAreEventMembers(event, ["oid-fora"])).toThrow(/oid-fora/);
  });
});
