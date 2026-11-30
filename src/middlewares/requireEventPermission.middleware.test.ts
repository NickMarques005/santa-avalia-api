import { beforeEach, describe, expect, it, vi } from "vitest";

const { handleError } = vi.hoisted(() => ({ handleError: vi.fn() }));
vi.mock("@utils/handlers/response/responseHandler", () => ({ handleError }));

import { requireEventPermission } from "./requireEventPermission.middleware";

const event = { members: [{ uid: "u1", role: "avaliador" }], settings: { roles: { avaliador: { canManageEvaluations: true } } } };
const run = (req: any, ...perms: any[]) => {
  const next = vi.fn();
  requireEventPermission(...perms)(req, {} as any, next);
  return next;
};

beforeEach(() => handleError.mockClear());

describe("requireEventPermission", () => {
  it("libera quando o usuário tem a permissão", () => {
    const next = run({ event, user: { uid: "u1" } }, "canManageEvaluations");
    expect(next).toHaveBeenCalledOnce();
    expect(handleError).not.toHaveBeenCalled();
  });

  it("com várias permissões basta ter uma", () => {
    const next = run({ event, user: { uid: "u1" } }, "canPublish", "canManageEvaluations");
    expect(next).toHaveBeenCalledOnce();
  });

  it("sem a permissão ⇒ 403 INSUFFICIENT_EVENT_PERMISSION e não segue", () => {
    const next = run({ event, user: { uid: "u1" } }, "canPublish");
    expect(next).not.toHaveBeenCalled();
    expect(handleError).toHaveBeenCalledWith(expect.objectContaining({ status: 403, code: "INSUFFICIENT_EVENT_PERMISSION" }));
  });

  it("sem usuário ⇒ 401", () => {
    const next = run({ event }, "canManageEvaluations");
    expect(next).not.toHaveBeenCalled();
    expect(handleError).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
  });

  it("sem loadEvent antes ⇒ 500 (erro de montagem da rota, não do usuário)", () => {
    const next = run({ user: { uid: "u1" } }, "canManageEvaluations");
    expect(next).not.toHaveBeenCalled();
    expect(handleError).toHaveBeenCalledWith(expect.objectContaining({ status: 500 }));
  });
});
