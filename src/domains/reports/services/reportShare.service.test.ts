import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findActiveReportById: vi.fn(),
  findByTokenHash: vi.fn(),
  increment: vi.fn(),
  signedUrl: vi.fn(),
}));

const lean = (value: unknown) => ({ lean: () => ({ exec: async () => value }) });

vi.mock("../repositories/report.repository", () => ({ findActiveReportById: mocks.findActiveReportById, findReportById: vi.fn() }));
vi.mock("../repositories/reportShareLink.repository", () => ({
  findReportShareLinkByTokenHash: mocks.findByTokenHash,
  incrementShareLinkAccess: mocks.increment,
}));
vi.mock("@resources/storage/services/reportStorage.service", () => ({ reportStorageService: { getSignedDownloadUrl: mocks.signedUrl } }));
vi.mock("./reportStatus.service", () => ({ assertCanAccessReport: vi.fn() }));
vi.mock("@utils/helpers/user/resolveUserObjectId.helper", () => ({ resolveUserObjectId: vi.fn() }));

import { resolvePublicReportShareService } from "./reportShare.service";

const activeShare = { _id: "s1", reportId: "r1", status: "active", expiresAt: new Date(Date.now() + 60_000), accessCount: 0, maxAccesses: null };

beforeEach(() => vi.clearAllMocks());

describe("resolvePublicReportShareService", () => {
  it("relatório na lixeira (ou inexistente): link não resolve e NÃO gasta acesso", async () => {
    mocks.findByTokenHash.mockResolvedValue(activeShare);
    mocks.findActiveReportById.mockReturnValue(lean(null));

    await expect(resolvePublicReportShareService("token")).rejects.toThrow("Link inválido ou expirado.");
    expect(mocks.increment).not.toHaveBeenCalled();
    expect(mocks.signedUrl).not.toHaveBeenCalled();
  });

  it("relatório ativo: resolve, conta o acesso e devolve a URL assinada", async () => {
    mocks.findByTokenHash.mockResolvedValue(activeShare);
    mocks.findActiveReportById.mockReturnValue(lean({ storageKey: "k", title: "Relatório", format: "pdf" }));
    mocks.signedUrl.mockResolvedValue("https://signed");

    await expect(resolvePublicReportShareService("token")).resolves.toEqual({ downloadUrl: "https://signed" });
    expect(mocks.increment).toHaveBeenCalledTimes(1);
  });
});
