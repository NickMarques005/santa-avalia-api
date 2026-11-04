import { describe, expect, it } from "vitest";
import { readImageInfo } from "./imageInfo.helper";
import { getDefaultReportLogo } from "../services/reportLogo.service";

const png = (width: number, height: number) => {
  const data = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data);
  data.writeUInt32BE(13, 8);
  data.write("IHDR", 12, "ascii");
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
};

// SOI + APP0 (ignorado) + SOF0 com as dimensões pedidas.
const jpeg = (width: number, height: number) => {
  const data = Buffer.alloc(40);
  data.writeUInt16BE(0xffd8, 0);
  data.writeUInt16BE(0xffe0, 2);
  data.writeUInt16BE(6, 4); // APP0 com 4 bytes de corpo
  data.writeUInt16BE(0xffc0, 10);
  data.writeUInt16BE(17, 12);
  data[14] = 8;
  data.writeUInt16BE(height, 15);
  data.writeUInt16BE(width, 17);
  return data;
};

describe("readImageInfo", () => {
  it("lê tipo e dimensões de PNG e de JPEG pelos bytes", () => {
    expect(readImageInfo(png(300, 120))).toEqual({ type: "png", width: 300, height: 120 });
    expect(readImageInfo(jpeg(64, 32))).toEqual({ type: "jpg", width: 64, height: 32 });
  });

  it("recusa o que não é PNG/JPEG, mesmo que o chamador chame de imagem (WebP, GIF, SVG, texto)", () => {
    expect(readImageInfo(Buffer.from("RIFF0000WEBPVP8 "))).toBeNull();
    expect(readImageInfo(Buffer.from("GIF89a..........................."))).toBeNull();
    expect(readImageInfo(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
    expect(readImageInfo(Buffer.alloc(0))).toBeNull();
  });

  it("dimensão zero ou cabeçalho truncado não passa", () => {
    expect(readImageInfo(png(0, 10))).toBeNull();
    expect(readImageInfo(png(10, 10).subarray(0, 20))).toBeNull();
  });

  it("a logo padrão embutida é um PNG válido e leve", () => {
    const logo = getDefaultReportLogo();
    expect(logo.type).toBe("png");
    expect(logo.width).toBeGreaterThan(50);
    expect(logo.height).toBeGreaterThan(50);
    expect(logo.data.length).toBeLessThan(200 * 1024);
  });
});
