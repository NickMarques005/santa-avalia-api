import { describe, expect, it } from "vitest";
import { getProjectEditLockBlock } from "./projectEditLock.helper";

const brt = (iso: string) => new Date(`${iso}-03:00`);
const AFTER = brt("2026-10-21T08:00:00");
const BEFORE = brt("2026-10-20T08:00:00");

describe("getProjectEditLockBlock", () => {
  it("sem prazo (evento antigo ou nunca definido): nunca trava", () => {
    expect(getProjectEditLockBlock(undefined, AFTER)).toBeNull();
    expect(getProjectEditLockBlock({ submissions: { deadline: null } }, AFTER)).toBeNull();
  });

  it("antes do prazo, e no próprio dia dele: livre", () => {
    expect(getProjectEditLockBlock({ submissions: { deadline: "2026-10-20" } }, BEFORE)).toBeNull();
    expect(getProjectEditLockBlock({ submissions: { deadline: "2026-10-20" } }, brt("2026-10-20T23:00:00"))).toBeNull();
  });

  it("depois do prazo trava, com código estável e a data no motivo", () => {
    const block = getProjectEditLockBlock({ submissions: { deadline: "2026-10-20" } }, AFTER);

    expect(block?.code).toBe("PROJECT_EDIT_DEADLINE_PASSED");
    expect(block?.reason).toContain("20/10/2026");
  });

  it("allowEditsAfterDeadline libera mesmo vencido", () => {
    expect(
      getProjectEditLockBlock({ submissions: { deadline: "2026-10-20", allowEditsAfterDeadline: true } }, AFTER),
    ).toBeNull();
  });
});
