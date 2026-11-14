import { beforeEach, describe, expect, it, vi } from "vitest";

const moveImageFromTemp = vi.fn();
vi.mock("@resources/storage/services/objectStorage.service", () => ({
  objectStorageService: { moveImageFromTemp: (...args: unknown[]) => moveImageFromTemp(...args), deleteImage: vi.fn() },
}));

const { resolvePresentationImage } = await import("./presentationImage.helper");

const current = { url: "https://cdn/presentations/a.webp", imageId: "santaavalia/presentations/a" };

describe("resolvePresentationImage", () => {
  beforeEach(() => moveImageFromTemp.mockReset());

  it("null = sem avatar", async () => {
    expect(await resolvePresentationImage(null, current)).toBeNull();
  });

  it("mesmo avatar: mantém o salvo (ignora a URL do cliente)", async () => {
    expect(await resolvePresentationImage({ url: "https://evil", imageId: current.imageId }, current)).toBe(current);
    expect(moveImageFromTemp).not.toHaveBeenCalled();
  });

  it("upload novo em temp: move para a pasta das apresentações", async () => {
    moveImageFromTemp.mockResolvedValue({ newUrl: "https://cdn/presentations/b.webp", newPublicId: "santaavalia/presentations/b" });
    const result = await resolvePresentationImage({ url: "https://cdn/temp/b.webp", imageId: "santaavalia/temp/b" }, current);
    expect(moveImageFromTemp).toHaveBeenCalledWith("santaavalia/temp/b", "presentation");
    expect(result).toEqual({ url: "https://cdn/presentations/b.webp", imageId: "santaavalia/presentations/b" });
  });

  it("arquivo de outro registro (fora de temp) é recusado", async () => {
    await expect(
      resolvePresentationImage({ url: "x", imageId: "santaavalia/profile/alguem" }, current),
    ).rejects.toThrow("Imagem inválida");
    await expect(resolvePresentationImage({ url: "x", imageId: "santaavalia/temp/../profile/x" }, null)).rejects.toThrow();
  });
});
