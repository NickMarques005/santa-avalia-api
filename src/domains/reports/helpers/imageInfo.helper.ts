export type ReportImageType = "png" | "jpg";

export interface ImageInfo {
    type: ReportImageType;
    width: number;
    height: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Marcadores SOF do JPEG (quadro com as dimensões); C4/C8/CC não são quadro.
const isJpegFrameMarker = (marker: number): boolean =>
    marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

const readPng = (data: Buffer): ImageInfo | null => {
    if (data.length < 24 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
    // IHDR: largura e altura são os 4 primeiros bytes de cada campo, a partir do byte 16.
    return { type: "png", width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
};

const readJpeg = (data: Buffer): ImageInfo | null => {
    if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
    let offset = 2;
    while (offset + 9 < data.length) {
        if (data[offset] !== 0xff) return null;
        const marker = data[offset + 1];
        if (isJpegFrameMarker(marker)) return { type: "jpg", height: data.readUInt16BE(offset + 5), width: data.readUInt16BE(offset + 7) };
        offset += 2 + data.readUInt16BE(offset + 2);
    }
    return null;
};

/**
 * Formato e dimensões de uma imagem PNG ou JPEG — os únicos que PDFKit e Word embutem (WebP/AVIF/SVG não). Lê só
 * o cabeçalho; o tipo vem dos bytes, nunca do `Content-Type` nem da extensão. `null` = não é PNG/JPEG válido.
 */
export const readImageInfo = (data: Buffer): ImageInfo | null => {
    const info = readPng(data) ?? readJpeg(data);
    return info && info.width > 0 && info.height > 0 ? info : null;
};
