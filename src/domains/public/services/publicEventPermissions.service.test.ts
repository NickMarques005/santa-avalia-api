import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findPermissionEventDoc: vi.fn(), getUserRoleByUid: vi.fn() }));
vi.mock("../repositories/publicResults.repository", () => ({ findPermissionEventDoc: mocks.findPermissionEventDoc }));
vi.mock("@domains/users/services/userRole.service", () => ({ getUserRoleByUid: mocks.getUserRoleByUid }));

import { findEventManageActions, isEventEvaluationsManager } from "./publicEventPermissions.service";

const EVENT_ID = new Types.ObjectId();
const doc = (over: Record<string, unknown> = {}) => ({
  organizerIds: ["m-org"],
  memberIds: [
    { _id: "m-org", uid: "org", role: "" },
    { _id: "m-gestor", uid: "gestor", role: "gestor" },
    { _id: "m-av", uid: "avaliador", role: "avaliador" },
  ],
  settings: { roles: { gestor: { canManageEvaluations: true, canManageSettings: true, canPublish: true }, avaliador: {} } },
  ...over,
});

beforeEach(() => {
  mocks.findPermissionEventDoc.mockResolvedValue(doc());
  mocks.getUserRoleByUid.mockResolvedValue({ role: "usuario" });
});

describe("isEventEvaluationsManager", () => {
  it("organizador e papel com canManageEvaluations gerenciam (sem consultar o papel global)", async () => {
    expect(await isEventEvaluationsManager(EVENT_ID, "org")).toBe(true);
    expect(await isEventEvaluationsManager(EVENT_ID, "gestor")).toBe(true);
    expect(mocks.getUserRoleByUid).not.toHaveBeenCalled();
  });

  it("membro sem a permissão não gerencia; administrador global sempre gerencia", async () => {
    expect(await isEventEvaluationsManager(EVENT_ID, "avaliador")).toBe(false);
    mocks.getUserRoleByUid.mockResolvedValue({ role: "administrador" });
    expect(await isEventEvaluationsManager(EVENT_ID, "qualquer")).toBe(true);
  });

  it("evento inexistente só libera o administrador", async () => {
    mocks.findPermissionEventDoc.mockResolvedValue(null);
    expect(await isEventEvaluationsManager(EVENT_ID, "org")).toBe(false);
  });
});

describe("findEventManageActions", () => {
  it("segue as permissões do papel (organizador tem as duas; avaliador nenhuma)", async () => {
    expect(await findEventManageActions(EVENT_ID, "org")).toEqual({ canManageSettings: true, canPublish: true });
    expect(await findEventManageActions(EVENT_ID, "gestor")).toEqual({ canManageSettings: true, canPublish: true });
    expect(await findEventManageActions(EVENT_ID, "avaliador")).toEqual({ canManageSettings: false, canPublish: false });
  });

  it("evento arquivado ou inexistente não libera nada — nem para o organizador", async () => {
    mocks.findPermissionEventDoc.mockResolvedValue(doc({ isArchived: true }));
    expect(await findEventManageActions(EVENT_ID, "org")).toEqual({ canManageSettings: false, canPublish: false });
    mocks.findPermissionEventDoc.mockResolvedValue(null);
    expect(await findEventManageActions(EVENT_ID, "org")).toEqual({ canManageSettings: false, canPublish: false });
  });
});
