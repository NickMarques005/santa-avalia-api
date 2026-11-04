import { beforeEach, describe, expect, it, vi } from "vitest";

/** Versionamento automático (`periodic`/`leave`): o override do evento vence a preferência pessoal; manual/publish nunca dependem dela. */

const findLatest = vi.hoisted(() => vi.fn());
const personal = vi.hoisted(() => vi.fn());

vi.mock("../repositories/formVersion.repository", () => ({ FormVersionRepository: { findLatest } }));
vi.mock("@domains/formGlobalSettings/services/formGlobalSettings.service", () => ({ isAutoVersioningEnabled: personal }));

import { createFormVersionService } from "./formVersion.service";

// Versão recente (dentro do piso de 2h) e conteúdo diferente: se a flag deixar passar, a decisão seguinte é "debounce".
const latest = { id: "v1", formId: "f1", createdAt: new Date().toISOString(), sections: [], header: undefined, settings: undefined };
const input = { trigger: "periodic", title: "F", sections: [{ id: "s1" }] } as never;

const lastWarning = (spy: ReturnType<typeof vi.spyOn>) => String(spy.mock.calls.at(-1)?.[0] ?? "");

beforeEach(() => {
  vi.clearAllMocks();
  findLatest.mockResolvedValue(latest);
});

describe("createFormVersionService — versionamento automático", () => {
  it("evento desligou (false): ignora mesmo com a preferência pessoal ligada, sem nem consultá-la", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    personal.mockResolvedValue(true);

    const result = await createFormVersionService("f1", input, "uid", false);

    expect(result.created).toBe(false);
    expect(personal).not.toHaveBeenCalled();
    expect(lastWarning(warn)).toContain("auto-versioning-disabled");
  });

  it("evento ligou (true): passa da flag mesmo com a preferência pessoal desligada", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    personal.mockResolvedValue(false);

    await createFormVersionService("f1", input, "uid", true);

    expect(personal).not.toHaveBeenCalled();
    expect(lastWarning(warn)).toContain("debounce");
  });

  it.each([undefined, null])("evento sem opinião (%s): vale a preferência pessoal", async (override) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    personal.mockResolvedValue(false);

    await createFormVersionService("f1", input, "uid", override);

    expect(personal).toHaveBeenCalledWith("uid");
    expect(lastWarning(warn)).toContain("auto-versioning-disabled");
  });

  it("manual não depende da flag (nem do override do evento)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    personal.mockResolvedValue(false);

    await createFormVersionService("f1", { ...(input as object), trigger: "manual" } as never, "uid", false);

    expect(personal).not.toHaveBeenCalled();
    expect(lastWarning(warn)).not.toContain("auto-versioning-disabled");
  });
});
