import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createUploadUrl: vi.fn(),
  head: vi.fn(),
  readRange: vi.fn(),
  remove: vi.fn(),
  probeMp4: vi.fn(),
}));

vi.mock("@resources/storage/services/videoStorage.service", () => ({
  videoStorageService: {
    createUploadUrl: mocks.createUploadUrl,
    head: mocks.head,
    readRange: mocks.readRange,
    delete: mocks.remove,
  },
  videoMimeFromKey: (key: string) => ({ mp4: "video/mp4", mov: "video/quicktime" })[key.split(".").pop() as string] ?? null,
}));
vi.mock("../helpers/mp4Probe.helper", async (importOriginal) => {
  const original = await importOriginal<typeof import("../helpers/mp4Probe.helper")>();
  return { ...original, probeMp4: mocks.probeMp4 };
});

import { Mp4ProbeError } from "../helpers/mp4Probe.helper";
import { videoUploadService } from "./videoUpload.service";

const KEY = "santaavalia/temp/videos/123e4567-e89b-12d3-a456-426614174000.mp4";
const MB = 1024 * 1024;
const videoUpload = () => videoUploadService.complete(KEY);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.remove.mockResolvedValue(undefined);
  mocks.head.mockResolvedValue({ size: 40 * MB, contentType: "video/mp4" });
  mocks.probeMp4.mockResolvedValue({ brand: "isom", durationSec: 95.04, videoCodec: "avc1" });
});

describe("videoUploadService.init", () => {
  it("emite a URL para mp4/mov dentro do limite", async () => {
    mocks.createUploadUrl.mockResolvedValue({ key: KEY, url: "https://r2/put", expiresIn: 900, headers: { "Content-Type": "video/mp4" } });
    await expect(videoUploadService.init({ mimeType: "video/mp4", size: 10 * MB })).resolves.toMatchObject({ videoId: KEY, uploadUrl: "https://r2/put" });
    expect(mocks.createUploadUrl).toHaveBeenCalledWith("video/mp4", 10 * MB);
  });

  it("recusa tipo fora da lista (WebM, AVI, HTML), tamanho inválido e acima de 150 MB", async () => {
    for (const mimeType of ["video/webm", "video/x-msvideo", "text/html", "application/pdf"]) {
      await expect(videoUploadService.init({ mimeType, size: MB })).rejects.toMatchObject({ statusCode: 400 });
    }
    await expect(videoUploadService.init({ mimeType: "video/mp4", size: 0 })).rejects.toMatchObject({ statusCode: 400 });
    await expect(videoUploadService.init({ mimeType: "video/mp4", size: 151 * MB })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.createUploadUrl).not.toHaveBeenCalled();
  });
});

describe("videoUploadService.complete", () => {
  it("aprova: devolve tipo, tamanho e duração; sem aviso de codec para H.264", async () => {
    await expect(videoUploadService.complete(KEY)).resolves.toEqual({
      videoId: KEY,
      mimeType: "video/mp4",
      size: 40 * MB,
      durationSec: 95,
      codecWarning: false,
      audioWarning: false,
    });
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("avisa HEVC", async () => {
    mocks.probeMp4.mockResolvedValue({ brand: "qt  ", durationSec: 30, videoCodec: "hvc1" });
    await expect(videoUploadService.complete(KEY)).resolves.toMatchObject({ codecWarning: true });
  });

  it("avisa áudio que o navegador pode não tocar (AC-3), mas não para AAC nem para vídeo sem áudio", async () => {
    mocks.probeMp4.mockResolvedValue({ brand: "isom", durationSec: 30, videoCodec: "avc1", audioCodec: "ac-3" });
    await expect(videoUpload()).resolves.toMatchObject({ audioWarning: true });
    mocks.probeMp4.mockResolvedValue({ brand: "isom", durationSec: 30, videoCodec: "avc1", audioCodec: "mp4a" });
    await expect(videoUpload()).resolves.toMatchObject({ audioWarning: false });
    mocks.probeMp4.mockResolvedValue({ brand: "isom", durationSec: 30, videoCodec: "avc1", audioCodec: null });
    await expect(videoUpload()).resolves.toMatchObject({ audioWarning: false });
  });

  it("key que não foi gerada pelo init (outro prefixo, path traversal, extensão) ⇒ 400 sem tocar no storage", async () => {
    for (const bad of [
      "santaavalia/forms/videos/123e4567-e89b-12d3-a456-426614174000.mp4",
      "santaavalia/temp/videos/../../profile/x.mp4",
      "santaavalia/temp/videos/123e4567-e89b-12d3-a456-426614174000.exe",
      "santaavalia/temp/abc.mp4",
    ]) {
      await expect(videoUploadService.complete(bad)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(mocks.head).not.toHaveBeenCalled();
  });

  it("upload não concluído ⇒ 404", async () => {
    mocks.head.mockResolvedValue(null);
    await expect(videoUploadService.complete(KEY)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("maior que 150 MB (o cliente mentiu no init) ⇒ 400 e apaga o temporário", async () => {
    mocks.head.mockResolvedValue({ size: 200 * MB, contentType: "video/mp4" });
    await expect(videoUploadService.complete(KEY)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.remove).toHaveBeenCalledWith(KEY);
    expect(mocks.probeMp4).not.toHaveBeenCalled();
  });

  it("mais de 3 minutos ⇒ 400 e apaga; 3 min com folga de arredondamento passa", async () => {
    mocks.probeMp4.mockResolvedValue({ brand: "isom", durationSec: 181.5, videoCodec: "avc1" });
    await expect(videoUploadService.complete(KEY)).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/3 minutos/) });
    expect(mocks.remove).toHaveBeenCalledWith(KEY);

    mocks.remove.mockClear();
    mocks.probeMp4.mockResolvedValue({ brand: "isom", durationSec: 180.4, videoCodec: "avc1" });
    await expect(videoUploadService.complete(KEY)).resolves.toMatchObject({ durationSec: 180.4 });
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("arquivo que não é MP4 válido ⇒ 400 e apaga", async () => {
    mocks.probeMp4.mockRejectedValue(new Mp4ProbeError("O arquivo não é um vídeo MP4/MOV válido."));
    await expect(videoUploadService.complete(KEY)).rejects.toMatchObject({ statusCode: 400, message: "O arquivo não é um vídeo MP4/MOV válido." });
    expect(mocks.remove).toHaveBeenCalledWith(KEY);
  });

  it("falha inesperada do storage propaga (não vira 'reprovado') e não apaga", async () => {
    mocks.probeMp4.mockRejectedValue(new Error("R2 indisponível"));
    await expect(videoUploadService.complete(KEY)).rejects.toThrow("R2 indisponível");
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
