import { describe, expect, it } from "vitest";
import { ForbiddenError, NotFoundError } from "@utils/errors";
import { assertTemplatePermission, type TemplateAction, type TemplatePermissionSubject } from "./templatePermission.helper";

const tpl = (over: Partial<TemplatePermissionSubject> = {}): TemplatePermissionSubject => ({ ownerId: "owner", visibility: "personal", ...over });
const allowed = (t: TemplatePermissionSubject, actor: string | null, action: TemplateAction, isAdmin = false) => {
  try {
    assertTemplatePermission(t, actor, isAdmin, action);
    return true;
  } catch {
    return false;
  }
};

describe("assertTemplatePermission", () => {
  it("admin pode tudo, inclusive promover a global", () => {
    for (const action of ["view", "edit", "toShared", "toGlobal", "archive", "delete"] as TemplateAction[]) {
      expect(allowed(tpl(), "outro", action, true)).toBe(true);
    }
  });

  it("view: personal de outro usuário responde 404 (não vaza que existe); shared/global qualquer um vê", () => {
    expect(() => assertTemplatePermission(tpl(), "outro", false, "view")).toThrow(NotFoundError);
    expect(allowed(tpl(), "owner", "view")).toBe(true);
    expect(allowed(tpl({ visibility: "shared" }), "outro", "view")).toBe(true);
    expect(allowed(tpl({ visibility: "global" }), null, "view")).toBe(true);
  });

  it("edit: dono, ou qualquer um quando o template é editável por outros", () => {
    expect(allowed(tpl(), "owner", "edit")).toBe(true);
    expect(() => assertTemplatePermission(tpl({ visibility: "shared" }), "outro", false, "edit")).toThrow(ForbiddenError);
    expect(allowed(tpl({ visibility: "shared", isEditableByOthers: true }), "outro", "edit")).toBe(true);
  });

  it("compartilhar, arquivar e excluir: só o dono", () => {
    for (const action of ["toShared", "archive", "delete"] as TemplateAction[]) {
      expect(allowed(tpl(), "owner", action)).toBe(true);
      expect(allowed(tpl({ isEditableByOthers: true }), "outro", action)).toBe(false);
    }
  });

  it("toGlobal: nem o dono (só admin)", () => {
    expect(() => assertTemplatePermission(tpl(), "owner", false, "toGlobal")).toThrow(ForbiddenError);
  });

  it("sem actor ou sem dono ninguém é tratado como dono", () => {
    expect(allowed(tpl({ ownerId: null }), null, "delete")).toBe(false);
    expect(allowed(tpl(), null, "edit")).toBe(false);
  });
});
