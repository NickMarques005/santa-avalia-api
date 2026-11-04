/**
 * Lê só os metadados de um MP4/MOV (ISO BMFF) por leituras de faixa de bytes — o arquivo inteiro NUNCA entra em
 * memória: caixas `mdat` (o vídeo em si) são puladas pelo tamanho declarado. Em arquivos de celular o `moov` fica no
 * fim do arquivo; a caminhada pelas caixas de topo o encontra com poucas leituras pequenas.
 *
 * Módulo puro (sem R2): quem chama injeta `readRange`.
 */
export type RangeReader = (start: number, length: number) => Promise<Buffer>;

export interface Mp4Probe {
  brand: string;
  durationSec: number;
  /** FourCC do codec de vídeo (`avc1`, `hvc1`, `hev1`, `av01`…) ou `null` se não houver trilha de vídeo legível. */
  videoCodec: string | null;
  /** FourCC do codec de áudio (`mp4a`, `ac-3`, `Opus`…) ou `null` se o arquivo não tem trilha de áudio. */
  audioCodec: string | null;
}

export class Mp4ProbeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Mp4ProbeError";
  }
}

/** Marcas aceitas em `ftyp` (principal ou compatível): MP4 comum, iTunes/QuickTime e DASH. */
const ALLOWED_BRANDS = new Set(["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "qt  ", "dash"]);

const MAX_TOP_LEVEL_BOXES = 64;
/** Um `moov` de 3 min tem poucas centenas de KB; o teto protege a memória de um arquivo malformado. */
const MAX_MOOV_BYTES = 16 * 1024 * 1024;
const MAX_FTYP_BYTES = 4096;

interface BoxHeader {
  type: string;
  /** Início do conteúdo (depois do cabeçalho). */
  payloadStart: number;
  end: number;
}

const readBoxHeader = (buffer: Buffer, offset: number, limit: number): BoxHeader => {
  if (offset + 8 > buffer.length) throw new Mp4ProbeError("Arquivo de vídeo corrompido ou incompleto.");
  let size = buffer.readUInt32BE(offset);
  const type = buffer.toString("latin1", offset + 4, offset + 8);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > buffer.length) throw new Mp4ProbeError("Arquivo de vídeo corrompido ou incompleto.");
    const big = buffer.readBigUInt64BE(offset + 8);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Mp4ProbeError("Arquivo de vídeo inválido.");
    size = Number(big);
    headerSize = 16;
  } else if (size === 0) {
    size = limit - offset; // a caixa vai até o fim do arquivo
  }
  if (size < headerSize || offset + size > limit) throw new Mp4ProbeError("Arquivo de vídeo corrompido ou incompleto.");
  return { type, payloadStart: offset + headerSize, end: offset + size };
};

const findChild = (buffer: Buffer, start: number, end: number, type: string): BoxHeader | null => {
  let offset = start;
  while (offset + 8 <= end) {
    const box = readBoxHeader(buffer, offset, end);
    if (box.type === type) return box;
    offset = box.end;
  }
  return null;
};

const parseMvhdDurationSec = (buffer: Buffer, mvhd: BoxHeader): number => {
  const p = mvhd.payloadStart;
  const version = buffer[p];
  let timescale: number;
  let duration: number;
  if (version === 1) {
    if (p + 32 > mvhd.end) throw new Mp4ProbeError("Não foi possível ler a duração do vídeo.");
    timescale = buffer.readUInt32BE(p + 20);
    duration = Number(buffer.readBigUInt64BE(p + 24));
  } else {
    if (p + 20 > mvhd.end) throw new Mp4ProbeError("Não foi possível ler a duração do vídeo.");
    timescale = buffer.readUInt32BE(p + 12);
    duration = buffer.readUInt32BE(p + 16);
  }
  if (!timescale || !Number.isFinite(duration)) throw new Mp4ProbeError("Não foi possível ler a duração do vídeo.");
  return duration / timescale;
};

/** Codec da primeira trilha cujo `hdlr` é `handler` (`vide`/`soun`): trak → mdia → (hdlr, minf → stbl → stsd → 1ª entrada). */
const findTrackCodec = (buffer: Buffer, moov: BoxHeader, handler: "vide" | "soun"): string | null => {
  let offset = moov.payloadStart;
  while (offset + 8 <= moov.end) {
    const box = readBoxHeader(buffer, offset, moov.end);
    offset = box.end;
    if (box.type !== "trak") continue;
    const mdia = findChild(buffer, box.payloadStart, box.end, "mdia");
    if (!mdia) continue;
    const hdlr = findChild(buffer, mdia.payloadStart, mdia.end, "hdlr");
    if (!hdlr || hdlr.payloadStart + 12 > hdlr.end || buffer.toString("latin1", hdlr.payloadStart + 8, hdlr.payloadStart + 12) !== handler) continue;
    const minf = findChild(buffer, mdia.payloadStart, mdia.end, "minf");
    const stbl = minf && findChild(buffer, minf.payloadStart, minf.end, "stbl");
    const stsd = stbl && findChild(buffer, stbl.payloadStart, stbl.end, "stsd");
    if (stsd && stsd.payloadStart + 16 <= stsd.end) return buffer.toString("latin1", stsd.payloadStart + 12, stsd.payloadStart + 16);
    return null;
  }
  return null;
};

export const probeMp4 = async (readRange: RangeReader, totalSize: number): Promise<Mp4Probe> => {
  if (totalSize < 16) throw new Mp4ProbeError("Arquivo de vídeo inválido.");

  // ftyp sempre abre o arquivo: confere a marca antes de qualquer outra leitura.
  const head = await readRange(0, Math.min(MAX_FTYP_BYTES, totalSize));
  const ftyp = readBoxHeader(head, 0, Math.min(head.length, totalSize));
  if (ftyp.type !== "ftyp" || ftyp.payloadStart + 8 > ftyp.end) throw new Mp4ProbeError("O arquivo não é um vídeo MP4/MOV válido.");
  const brands = [head.toString("latin1", ftyp.payloadStart, ftyp.payloadStart + 4)];
  for (let at = ftyp.payloadStart + 8; at + 4 <= ftyp.end; at += 4) brands.push(head.toString("latin1", at, at + 4));
  const brand = brands.find((candidate) => ALLOWED_BRANDS.has(candidate));
  if (!brand) throw new Mp4ProbeError("O arquivo não é um vídeo MP4/MOV válido.");

  let offset = ftyp.end;
  for (let hops = 0; hops < MAX_TOP_LEVEL_BOXES && offset < totalSize; hops++) {
    const header = await readRange(offset, Math.min(16, totalSize - offset));
    const box = readBoxHeader(header, 0, totalSize - offset);
    const size = box.end; // relativo a `offset`, pois o cabeçalho lido começa nele
    if (box.type === "moov") {
      if (size > MAX_MOOV_BYTES) throw new Mp4ProbeError("Arquivo de vídeo inválido.");
      const moovBytes = await readRange(offset, size);
      const moov = readBoxHeader(moovBytes, 0, moovBytes.length);
      const mvhd = findChild(moovBytes, moov.payloadStart, moov.end, "mvhd");
      if (!mvhd) throw new Mp4ProbeError("Não foi possível ler a duração do vídeo.");
      return {
        brand,
        durationSec: parseMvhdDurationSec(moovBytes, mvhd),
        videoCodec: findTrackCodec(moovBytes, moov, "vide"),
        audioCodec: findTrackCodec(moovBytes, moov, "soun"),
      };
    }
    offset += size;
  }
  throw new Mp4ProbeError("Não foi possível ler a duração do vídeo.");
};
