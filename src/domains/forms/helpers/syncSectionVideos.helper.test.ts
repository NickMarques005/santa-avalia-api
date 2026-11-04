import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  moveFromTemp: vi.fn(),
  head: vi.fn(),
  increment: vi.fn(),
  decrement: vi.fn(),
}));

vi.mock("@resources/storage/services/videoStorage.service", () => ({ videoStorageService: { moveFromTemp: mocks.moveFromTemp, head: mocks.head } }));
vi.mock("@resources/storage/services/objectStorage.service", () => ({
  objectStorageService: {},
  isStorageNotFoundError: (err: { name?: string }) => err?.name === "NoSuchKey",
}));
vi.mock("@domains/assets/services/asset.service", () => ({
  incrementAssetReference: mocks.increment,
  decrementAssetReference: mocks.decrement,
}));

import { referenceSectionImages, resolveVideoId, syncSectionImages } from "./syncSectionImages.helper";

const TEMP = "santaavalia/temp/videos/123e4567-e89b-12d3-a456-426614174000.mp4";
const FINAL = "santaavalia/forms/videos/123e4567-e89b-12d3-a456-426614174000.mp4";
const OTHER = "santaavalia/forms/videos/99999999-e89b-12d3-a456-426614174000.mp4";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.moveFromTemp.mockResolvedValue(FINAL);
  mocks.head.mockResolvedValue(null);
});

describe("resolveVideoId", () => {
  it("vídeo novo em temp/: move para a pasta definitiva e referencia o asset", async () => {
    await expect(resolveVideoId(null, TEMP, "vídeo")).resolves.toBe(FINAL);
    expect(mocks.moveFromTemp).toHaveBeenCalledWith(TEMP, "form-video");
    expect(mocks.increment).toHaveBeenCalledWith(FINAL, "form-video");
    expect(mocks.decrement).not.toHaveBeenCalled();
  });

  it("trocar o vídeo solta a referência do antigo", async () => {
    await resolveVideoId(OTHER, TEMP, "vídeo");
    expect(mocks.decrement).toHaveBeenCalledWith(OTHER);
    expect(mocks.increment).toHaveBeenCalledWith(FINAL, "form-video");
  });

  it("sem mudança não mexe na contagem", async () => {
    await expect(resolveVideoId(FINAL, FINAL, "vídeo")).resolves.toBe(FINAL);
    expect(mocks.increment).not.toHaveBeenCalled();
    expect(mocks.decrement).not.toHaveBeenCalled();
  });

  it("reenvio do id de temp/ já movido (404) com vídeo definitivo salvo é idempotente", async () => {
    mocks.moveFromTemp.mockRejectedValue(Object.assign(new Error("gone"), { name: "NoSuchKey" }));
    await expect(resolveVideoId(FINAL, TEMP, "vídeo")).resolves.toBe(FINAL);
    expect(mocks.increment).not.toHaveBeenCalled();
  });

  it("temp/ já movido (404) e destino existente: adota o definitivo e referencia uma vez", async () => {
    mocks.moveFromTemp.mockRejectedValue(Object.assign(new Error("gone"), { name: "NoSuchKey" }));
    mocks.head.mockResolvedValue({ size: 1, contentType: "video/mp4" });
    await expect(resolveVideoId(null, TEMP, "vídeo")).resolves.toBe(FINAL);
    expect(mocks.head).toHaveBeenCalledWith(FINAL);
    expect(mocks.increment).toHaveBeenCalledWith(FINAL, "form-video");
  });

  it("temp/ já movido e o banco já aponta para o definitivo: não conta de novo", async () => {
    mocks.moveFromTemp.mockRejectedValue(Object.assign(new Error("gone"), { name: "NoSuchKey" }));
    mocks.head.mockResolvedValue({ size: 1, contentType: "video/mp4" });
    await expect(resolveVideoId(FINAL, TEMP, "vídeo")).resolves.toBe(FINAL);
    expect(mocks.increment).not.toHaveBeenCalled();
    expect(mocks.decrement).not.toHaveBeenCalled();
  });

  it("temp/ sumiu e nada definitivo existe, sem vídeo anterior: propaga o erro", async () => {
    mocks.moveFromTemp.mockRejectedValue(Object.assign(new Error("gone"), { name: "NoSuchKey" }));
    await expect(resolveVideoId(null, TEMP, "vídeo")).rejects.toThrow("gone");
  });

  it("falha de storage sem vídeo anterior propaga", async () => {
    mocks.moveFromTemp.mockRejectedValue(new Error("R2 caiu"));
    await expect(resolveVideoId(null, TEMP, "vídeo")).rejects.toThrow("R2 caiu");
  });
});

describe("syncSectionImages com blocos de vídeo", () => {
  const section = (video: Record<string, unknown> | undefined) => ({
    id: "s1",
    content: [{ id: "v1", type: "video", ...(video ? { video } : {}) }],
  });

  it("move o vídeo de temp/ e devolve o videoId definitivo no conteúdo", async () => {
    const out = await syncSectionImages([section({ videoId: TEMP, mimeType: "video/mp4" })], undefined);
    expect((out[0] as any).content[0].video.videoId).toBe(FINAL);
  });

  it("remover o bloco (ou limpar o vídeo) decrementa a referência do vídeo antigo", async () => {
    const current = [section({ videoId: FINAL, mimeType: "video/mp4" })] as any;
    await syncSectionImages([{ id: "s1", content: [] }], current);
    expect(mocks.decrement).toHaveBeenCalledWith(FINAL);
  });

  it("vídeo inalterado não gera nenhuma chamada de contagem", async () => {
    const current = [section({ videoId: FINAL, mimeType: "video/mp4" })] as any;
    await syncSectionImages([section({ videoId: FINAL, mimeType: "video/mp4" })], current);
    expect(mocks.increment).not.toHaveBeenCalled();
    expect(mocks.decrement).not.toHaveBeenCalled();
  });
});

describe("referenceSectionImages (duplicar form / template)", () => {
  it("a cópia aponta para o MESMO vídeo e sobe a contagem uma vez por bloco", async () => {
    const sections = [{ id: "s1", content: [{ id: "v1", type: "video", video: { videoId: FINAL, mimeType: "video/mp4" } }] }] as any;
    const out = await referenceSectionImages(sections);
    expect((out[0].content[0] as any).video.videoId).toBe(FINAL);
    expect(mocks.increment).toHaveBeenCalledTimes(1);
    expect(mocks.increment).toHaveBeenCalledWith(FINAL, "form-video");
  });

  it("bloco de vídeo sem arquivo não referencia nada", async () => {
    await referenceSectionImages([{ id: "s1", content: [{ id: "v1", type: "video" }] }] as any);
    expect(mocks.increment).not.toHaveBeenCalled();
  });
});
