import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ acceptLegalByUid: vi.fn() }));
vi.mock("../repositories/user.repository", () => ({ acceptLegalByUid: mocks.acceptLegalByUid }));

import { legalService } from "./legal.service";
import { LEGAL_VERSIONS } from "../constants/legalVersions";

const current = { termsVersion: LEGAL_VERSIONS.terms, privacyVersion: LEGAL_VERSIONS.privacy };

beforeEach(() => vi.clearAllMocks());

describe("legalService.accept", () => {
  it("grava o aceite da versão vigente e devolve o registro", async () => {
    const legal = { ...current, acceptedAt: new Date("2026-10-15") };
    mocks.acceptLegalByUid.mockResolvedValue({ legal });

    await expect(legalService.accept("u1", current)).resolves.toEqual(legal);
    expect(mocks.acceptLegalByUid).toHaveBeenCalledWith("u1", current);
  });

  it("recusa versão desatualizada sem gravar", async () => {
    await expect(legalService.accept("u1", { ...current, termsVersion: "0.1" })).rejects.toThrow(/atualizados/);
    await expect(legalService.accept("u1", { ...current, privacyVersion: "0.1" })).rejects.toThrow(/atualizados/);
    expect(mocks.acceptLegalByUid).not.toHaveBeenCalled();
  });

  it("404 quando o usuário não existe", async () => {
    mocks.acceptLegalByUid.mockResolvedValue(null);
    await expect(legalService.accept("u1", current)).rejects.toThrow(/não encontrado/);
  });
});
