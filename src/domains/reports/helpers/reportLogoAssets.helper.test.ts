import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  move: vi.fn(),
  exists: vi.fn(),
  increment: vi.fn(async () => undefined),
  decrement: vi.fn(async () => undefined),
}));

vi.mock("@resources/storage/services/objectStorage.service", () => ({ objectStorageService: { moveImageFromTemp: mocks.move } }));
vi.mock("@resources/storage/services/imageDeliveryUrl.service", () => ({ generateImageUrl: (id: string) => `https://cdn.test/${id}` }));
vi.mock("@domains/assets/models/asset.model", () => ({ AssetModel: { exists: mocks.exists } }));
vi.mock("@domains/assets/services/asset.service", () => ({
  AssetService: { incrementAssetReference: mocks.increment, decrementAssetReference: mocks.decrement },
}));

import { claimReportLogo, isReportLogoImageId, releaseReportLogo, swapReportLogo } from "./reportLogoAssets.helper";

const PERMANENT = "santaavalia/reports/logos/a.png";

beforeEach(() => vi.clearAllMocks());

describe("isReportLogoImageId", () => {
  it("aceita só temp/ e a pasta de logos, sem traversal", () => {
    expect(isReportLogoImageId("santaavalia/temp/x.png")).toBe(true);
    expect(isReportLogoImageId(PERMANENT)).toBe(true);
    expect(isReportLogoImageId("santaavalia/profile/x.png")).toBe(false);
    expect(isReportLogoImageId("santaavalia/reports/logos/../profile/x.png")).toBe(false);
  });
});

describe("claimReportLogo", () => {
  it("temp: move para a pasta definitiva, conta a referência e calcula a URL", async () => {
    mocks.move.mockResolvedValue({ newPublicId: PERMANENT });
    const result = await claimReportLogo({ logoImageId: "santaavalia/temp/a.png", primaryColor: "#111111" } as never);
    expect(result).toEqual({ primaryColor: "#111111", logoImageId: PERMANENT, logoUrl: `https://cdn.test/${PERMANENT}` });
    expect(mocks.increment).toHaveBeenCalledWith(PERMANENT, "report-logo");
  });

  it("definitivo existente: só conta a referência; desconhecido é recusado", async () => {
    mocks.exists.mockResolvedValueOnce({ _id: 1 });
    await claimReportLogo({ logoImageId: PERMANENT });
    expect(mocks.move).not.toHaveBeenCalled();
    expect(mocks.increment).toHaveBeenCalledTimes(1);

    mocks.exists.mockResolvedValueOnce(null);
    await expect(claimReportLogo({ logoImageId: PERMANENT })).rejects.toThrow();
  });

  it("sem logo própria: limpa id e URL e não conta nada", async () => {
    expect(await claimReportLogo({ logoImageId: null, showLogo: false })).toEqual({ showLogo: false, logoImageId: null, logoUrl: null });
    expect(mocks.increment).not.toHaveBeenCalled();
  });
});

describe("swapReportLogo / releaseReportLogo", () => {
  it("mesma logo: nada muda no contador", async () => {
    const result = await swapReportLogo({ logoImageId: PERMANENT, logoUrl: "u" }, { logoImageId: PERMANENT });
    expect(result).toEqual({ logoImageId: PERMANENT, logoUrl: "u" });
    expect(mocks.increment).not.toHaveBeenCalled();
    expect(mocks.decrement).not.toHaveBeenCalled();
  });

  it("troca: conta a nova e solta a antiga; remover só solta", async () => {
    mocks.move.mockResolvedValue({ newPublicId: "santaavalia/reports/logos/b.png" });
    await swapReportLogo({ logoImageId: PERMANENT }, { logoImageId: "santaavalia/temp/b.png" });
    expect(mocks.increment).toHaveBeenCalledWith("santaavalia/reports/logos/b.png", "report-logo");
    expect(mocks.decrement).toHaveBeenCalledWith(PERMANENT);

    vi.clearAllMocks();
    await swapReportLogo({ logoImageId: PERMANENT }, { logoImageId: null });
    expect(mocks.increment).not.toHaveBeenCalled();
    expect(mocks.decrement).toHaveBeenCalledWith(PERMANENT);
  });

  it("release sem logo é no-op", async () => {
    await releaseReportLogo({ showLogo: false });
    expect(mocks.decrement).not.toHaveBeenCalled();
  });
});
