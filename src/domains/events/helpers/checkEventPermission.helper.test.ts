import { describe, expect, it } from "vitest";
import { checkEventPermission, toPermissionEvent } from "./checkEventPermission.helper";

const event = (members: any[], roles: Record<string, Record<string, boolean>> = {}) => ({ members, settings: { roles } }) as any;

describe("checkEventPermission", () => {
  it("organizador passa em qualquer permissão, mesmo sem papel", () => {
    const ev = event([{ uid: "u1", role: "", isOrganizer: true }]);
    expect(checkEventPermission(ev, "u1", "canPublish")).toBe(true);
    expect(checkEventPermission(ev, "u1", "canManageEvaluations")).toBe(true);
  });

  it("membro vale o que o papel dele liberar nas configurações do evento", () => {
    const ev = event([{ uid: "u2", role: "avaliador" }], { avaliador: { canManageEvaluations: true, canPublish: false } });
    expect(checkEventPermission(ev, "u2", "canManageEvaluations")).toBe(true);
    expect(checkEventPermission(ev, "u2", "canPublish")).toBe(false);
  });

  it("permissão ausente no papel conta como negada (só `true` libera)", () => {
    const ev = event([{ uid: "u2", role: "avaliador" }], { avaliador: {} });
    expect(checkEventPermission(ev, "u2", "canGenerateReports")).toBe(false);
  });

  it("quem não é membro, membro sem papel ou papel sem configuração não passa", () => {
    const ev = event([{ uid: "u3", role: "" }, { uid: "u4", role: "fantasma" }]);
    expect(checkEventPermission(ev, "estranho", "canPublish")).toBe(false);
    expect(checkEventPermission(ev, "u3", "canPublish")).toBe(false);
    expect(checkEventPermission(ev, "u4", "canPublish")).toBe(false);
  });

  it("evento sem members/settings não quebra e nega", () => {
    expect(checkEventPermission({} as any, "u1", "canPublish")).toBe(false);
  });
});

describe("toPermissionEvent", () => {
  it("marca como organizador quem está em organizerIds e mantém uid/papel do membro", () => {
    const ev = toPermissionEvent({
      organizerIds: ["m1"],
      memberIds: [
        { _id: "m1", uid: "u1", role: "" },
        { _id: "m2", uid: "u2", role: "avaliador" },
      ],
      settings: { roles: { avaliador: { canPublish: true } } },
    });
    expect(checkEventPermission(ev, "u1", "canManageSettings")).toBe(true);
    expect(checkEventPermission(ev, "u2", "canPublish")).toBe(true);
    expect(checkEventPermission(ev, "u2", "canManageSettings")).toBe(false);
  });

  it("documento sem membros vira evento sem ninguém com permissão", () => {
    const ev = toPermissionEvent({});
    expect(ev.members).toEqual([]);
    expect(checkEventPermission(ev, "u1", "canPublish")).toBe(false);
  });
});
