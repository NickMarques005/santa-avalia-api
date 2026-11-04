import { describe, expect, it } from "vitest";
import { findFormVideo, isValidVideoFileName, videoKeyFromFileName } from "./formVideoAccess.helper";

const FILE = "123e4567-e89b-12d3-a456-426614174000.mp4";
const KEY = `santaavalia/forms/videos/${FILE}`;
const sections = [
  { content: [{ type: "title-description" }, { type: "video", video: { videoId: KEY, mimeType: "video/mp4" } }] },
  { content: [{ type: "video", video: { videoId: "santaavalia/temp/videos/aaaaaaaa-e89b-12d3-a456-426614174000.mp4", mimeType: "video/mp4" } }] },
];

describe("formVideoAccess", () => {
  it("reconstrói a key a partir do nome do arquivo", () => {
    expect(videoKeyFromFileName(FILE)).toBe(KEY);
  });

  it("só aceita nome <uuid>.mp4|mov (nada de caminho, ..)", () => {
    expect(isValidVideoFileName(FILE)).toBe(true);
    for (const bad of ["../x.mp4", `${FILE}/../../y`, "x.mp4", `${FILE}.exe`, "", "a/b.mp4"]) {
      expect(isValidVideoFileName(bad)).toBe(false);
    }
  });

  it("acha o vídeo que o formulário referencia", () => {
    expect(findFormVideo(sections, FILE)).toEqual({ videoId: KEY, mimeType: "video/mp4" });
  });

  it("vídeo que o form NÃO referencia (de outro form) ⇒ null", () => {
    expect(findFormVideo(sections, "00000000-e89b-12d3-a456-426614174000.mp4")).toBeNull();
    expect(findFormVideo([], FILE)).toBeNull();
    expect(findFormVideo(undefined, FILE)).toBeNull();
  });

  it("vídeo ainda em temp/ não é servido por esta rota (só o definitivo)", () => {
    expect(findFormVideo(sections, "aaaaaaaa-e89b-12d3-a456-426614174000.mp4")).toBeNull();
  });
});
