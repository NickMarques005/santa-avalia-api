import net from "net";
import { HttpError } from "@utils/errors";

/**
 * Scanner antivírus dos anexos (opção "D"), plugável por ambiente:
 *  - `FILE_SCANNER=off` (padrão): sem scan — escolha explícita, as demais camadas (lista fixa de tipos, magic bytes,
 *    storage privado, download como anexo) continuam valendo;
 *  - `FILE_SCANNER=clamav`: envia o buffer ao `clamd` (`CLAMD_HOST`/`CLAMD_PORT`, padrão 127.0.0.1:3310) pelo
 *    protocolo INSTREAM. Scanner fora do ar com o scan LIGADO ⇒ o upload é recusado (nunca aceita sem escanear).
 */
export type ScanResult = { status: "clean" } | { status: "infected"; signature: string };

export const isFileScannerEnabled = (): boolean => (process.env.FILE_SCANNER ?? "off").toLowerCase() === "clamav";

const SCAN_TIMEOUT_MS = 30_000;
const CHUNK_BYTES = 64 * 1024;

/** Protocolo INSTREAM: `zINSTREAM\0`, depois blocos `[tamanho uint32 BE][bytes]` e um bloco final de tamanho 0. */
export const scanWithClamd = (buffer: Buffer, host: string, port: number): Promise<ScanResult> =>
    new Promise((resolve, reject) => {
        const socket = net.createConnection({ host, port });
        let response = "";
        let settled = false;

        const finish = (action: () => void) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            action();
        };

        socket.setTimeout(SCAN_TIMEOUT_MS, () => finish(() => reject(new Error("clamd: tempo esgotado"))));
        socket.on("error", (err) => finish(() => reject(err)));
        socket.on("data", (data) => {
            response += data.toString("utf8");
        });
        socket.on("end", () => {
            finish(() => {
                const text = response.replace(/\0/g, "").trim();
                if (/OK$/.test(text)) return resolve({ status: "clean" });
                const found = /^stream:\s*(.+?)\s+FOUND$/.exec(text);
                if (found) return resolve({ status: "infected", signature: found[1] });
                reject(new Error(`clamd: resposta inesperada "${text}"`));
            });
        });
        socket.on("connect", () => {
            socket.write("zINSTREAM\0");
            for (let offset = 0; offset < buffer.length; offset += CHUNK_BYTES) {
                const chunk = buffer.subarray(offset, offset + CHUNK_BYTES);
                const size = Buffer.alloc(4);
                size.writeUInt32BE(chunk.length);
                socket.write(size);
                socket.write(chunk);
            }
            socket.write(Buffer.alloc(4));
        });
    });

export const fileScannerService = {
    /** `clean` também quando o scan está desligado — quem chama não precisa saber qual modo está ativo. */
    async scanBuffer(buffer: Buffer): Promise<ScanResult> {
        if (!isFileScannerEnabled()) return { status: "clean" };
        const host = process.env.CLAMD_HOST || "127.0.0.1";
        const port = Number(process.env.CLAMD_PORT) || 3310;
        try {
            return await scanWithClamd(buffer, host, port);
        } catch (err) {
            console.error("(fileScanner) Falha ao consultar o clamd:", err);
            throw new HttpError("Não foi possível verificar o arquivo agora. Tente novamente em instantes.", 503, "FILE_SCAN_UNAVAILABLE");
        }
    },
};
