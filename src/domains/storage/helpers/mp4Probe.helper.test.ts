import { describe, expect, it } from "vitest";
import { Mp4ProbeError, RangeReader, probeMp4 } from "./mp4Probe.helper";

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const box = (type: string, ...payload: Buffer[]) => {
  const body = Buffer.concat(payload);
  return Buffer.concat([u32(8 + body.length), Buffer.from(type, "latin1"), body]);
};
const ftyp = (brand = "isom") => box("ftyp", Buffer.from(brand, "latin1"), u32(0), Buffer.from("isom", "latin1"));

const mvhdV0 = (timescale: number, duration: number) =>
  box("mvhd", Buffer.alloc(4), u32(0), u32(0), u32(timescale), u32(duration), Buffer.alloc(80));
const mvhdV1 = (timescale: number, duration: number) => {
  const dur = Buffer.alloc(8);
  dur.writeBigUInt64BE(BigInt(duration));
  return box("mvhd", Buffer.from([1, 0, 0, 0]), Buffer.alloc(16), u32(timescale), dur, Buffer.alloc(80));
};
const videoTrak = (codec: string) =>
  box(
    "trak",
    box(
      "mdia",
      box("hdlr", Buffer.alloc(8), Buffer.from("vide", "latin1"), Buffer.alloc(12)),
      box("minf", box("stbl", box("stsd", Buffer.alloc(4), u32(1), box(codec, Buffer.alloc(8))))),
    ),
  );
const audioTrak = (codec?: string) =>
  box(
    "trak",
    box(
      "mdia",
      box("hdlr", Buffer.alloc(8), Buffer.from("soun", "latin1"), Buffer.alloc(12)),
      ...(codec ? [box("minf", box("stbl", box("stsd", Buffer.alloc(4), u32(1), box(codec, Buffer.alloc(8)))))] : []),
    ),
  );

/** Arquivo virtual: caixas reais nas posições dadas e zeros no resto (um `mdat` de 100 MB não ocupa memória). */
const virtualFile = (parts: { at: number; data: Buffer }[], totalSize: number): { read: RangeReader; reads: number[] } => {
  const reads: number[] = [];
  const read: RangeReader = async (start, length) => {
    reads.push(length);
    const out = Buffer.alloc(Math.max(0, Math.min(length, totalSize - start)));
    for (const part of parts) {
      const from = Math.max(start, part.at);
      const to = Math.min(start + out.length, part.at + part.data.length);
      if (to > from) part.data.copy(out, from - start, from - part.at, to);
    }
    return out;
  };
  return { read, reads };
};

/** ftyp + mdat declarado de `mdatSize` bytes + moov no FIM (arquivo de celular). */
const moovAtEnd = (moov: Buffer, mdatSize = 100 * 1024 * 1024) => {
  const head = ftyp();
  const mdatHeader = Buffer.concat([u32(mdatSize), Buffer.from("mdat", "latin1")]);
  const moovAt = head.length + mdatSize;
  return { parts: [{ at: 0, data: head }, { at: head.length, data: mdatHeader }, { at: moovAt, data: moov }], total: moovAt + moov.length };
};

describe("probeMp4", () => {
  it("moov no fim: lê a duração sem baixar o mdat", async () => {
    const moov = box("moov", mvhdV0(1000, 125_500), videoTrak("avc1"), audioTrak());
    const { parts, total } = moovAtEnd(moov);
    const file = virtualFile(parts, total);
    const result = await probeMp4(file.read, total);
    expect(result).toMatchObject({ brand: "isom", videoCodec: "avc1" });
    expect(result.durationSec).toBeCloseTo(125.5);
    expect(Math.max(...file.reads)).toBeLessThan(5000); // nunca leu os 100 MB do mdat
  });

  it("lê o codec do áudio (mp4a, ac-3) e devolve null quando não há trilha de áudio", async () => {
    const read = (moov: Buffer) => {
      const data = Buffer.concat([ftyp(), moov]);
      return probeMp4(async (s, l) => data.subarray(s, s + l), data.length);
    };
    expect((await read(box("moov", mvhdV0(1000, 5000), videoTrak("avc1"), audioTrak("mp4a")))).audioCodec).toBe("mp4a");
    expect((await read(box("moov", mvhdV0(1000, 5000), videoTrak("avc1"), audioTrak("ac-3")))).audioCodec).toBe("ac-3");
    expect((await read(box("moov", mvhdV0(1000, 5000), videoTrak("avc1")))).audioCodec).toBeNull();
    // a trilha de vídeo não é confundida com a de áudio
    expect((await read(box("moov", mvhdV0(1000, 5000), audioTrak("mp4a"), videoTrak("hvc1")))).videoCodec).toBe("hvc1");
  });

  it("faststart: moov logo depois do ftyp", async () => {
    const head = ftyp("mp42");
    const moov = box("moov", mvhdV0(600, 6000), videoTrak("hvc1"));
    const mdat = box("mdat", Buffer.alloc(32));
    const data = Buffer.concat([head, moov, mdat]);
    const result = await probeMp4(async (s, l) => data.subarray(s, s + l), data.length);
    expect(result).toMatchObject({ brand: "mp42", videoCodec: "hvc1" });
    expect(result.durationSec).toBeCloseTo(10);
  });

  it("mvhd versão 1 (64 bits)", async () => {
    const data = Buffer.concat([ftyp(), box("moov", mvhdV1(1000, 90_000))]);
    const result = await probeMp4(async (s, l) => data.subarray(s, s + l), data.length);
    expect(result.durationSec).toBeCloseTo(90);
    expect(result.videoCodec).toBeNull();
  });

  it("caixa de 64 bits (size=1) antes do moov é pulada", async () => {
    const big = Buffer.concat([u32(1), Buffer.from("free", "latin1"), Buffer.from([0, 0, 0, 0, 0, 0, 0, 24]), Buffer.alloc(8)]);
    const data = Buffer.concat([ftyp(), big, box("moov", mvhdV0(1000, 5000))]);
    const result = await probeMp4(async (s, l) => data.subarray(s, s + l), data.length);
    expect(result.durationSec).toBeCloseTo(5);
  });

  it("rejeita marca (ftyp) desconhecida e arquivo que não é MP4", async () => {
    const wrongBrand = Buffer.concat([box("ftyp", Buffer.from("zzzz", "latin1"), u32(0), Buffer.from("zzzz", "latin1")), box("moov", mvhdV0(1, 1))]);
    await expect(probeMp4(async (s, l) => wrongBrand.subarray(s, s + l), wrongBrand.length)).rejects.toBeInstanceOf(Mp4ProbeError);
    const html = Buffer.from("<html><body>não sou vídeo, mas tenho tamanho suficiente</body></html>");
    await expect(probeMp4(async (s, l) => html.subarray(s, s + l), html.length)).rejects.toBeInstanceOf(Mp4ProbeError);
  });

  it("sem moov, truncado ou com timescale 0 ⇒ erro", async () => {
    const noMoov = Buffer.concat([ftyp(), box("mdat", Buffer.alloc(64))]);
    await expect(probeMp4(async (s, l) => noMoov.subarray(s, s + l), noMoov.length)).rejects.toThrow(/duração/);
    const truncated = Buffer.concat([ftyp(), box("moov", mvhdV0(1000, 1000))]).subarray(0, 60);
    await expect(probeMp4(async (s, l) => truncated.subarray(s, s + l), truncated.length)).rejects.toBeInstanceOf(Mp4ProbeError);
    const zero = Buffer.concat([ftyp(), box("moov", mvhdV0(0, 1000))]);
    await expect(probeMp4(async (s, l) => zero.subarray(s, s + l), zero.length)).rejects.toThrow(/duração/);
  });

  it("caixa que declara mais bytes do que o arquivo tem ⇒ erro (não lê além do fim)", async () => {
    const liar = Buffer.concat([ftyp(), Buffer.concat([u32(5_000_000), Buffer.from("moov", "latin1")]), Buffer.alloc(16)]);
    await expect(probeMp4(async (s, l) => liar.subarray(s, s + l), liar.length)).rejects.toBeInstanceOf(Mp4ProbeError);
  });
});
