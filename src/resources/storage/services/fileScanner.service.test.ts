import net from "net";
import { afterEach, describe, expect, it } from "vitest";
import { fileScannerService, isFileScannerEnabled, scanWithClamd } from "./fileScanner.service";

/** clamd falso: lê o stream INSTREAM até o bloco final de tamanho 0 e responde com `reply`. */
const startFakeClamd = (reply: string) =>
  new Promise<{ port: number; received: () => Buffer; close: () => void }>((resolve) => {
    let received = Buffer.alloc(0);
    const server = net.createServer((socket) => {
      let data = Buffer.alloc(0);
      socket.on("data", (chunk) => {
        data = Buffer.concat([data, chunk]);
        const header = "zINSTREAM\0";
        if (data.length < header.length) return;
        let offset = header.length;
        const payload: Buffer[] = [];
        while (data.length >= offset + 4) {
          const size = data.readUInt32BE(offset);
          if (size === 0) {
            received = Buffer.concat(payload);
            socket.end(reply);
            return;
          }
          if (data.length < offset + 4 + size) return;
          payload.push(data.subarray(offset + 4, offset + 4 + size));
          offset += 4 + size;
        }
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      resolve({ port, received: () => received, close: () => server.close() });
    });
  });

const originalEnv = { ...process.env };
afterEach(() => {
  process.env = { ...originalEnv };
});

describe("scanWithClamd", () => {
  it("arquivo limpo ⇒ clean, e o clamd recebe exatamente os bytes (inclusive acima de um bloco)", async () => {
    const fake = await startFakeClamd("stream: OK\0");
    const buffer = Buffer.alloc(200_000, 7);
    await expect(scanWithClamd(buffer, "127.0.0.1", fake.port)).resolves.toEqual({ status: "clean" });
    expect(fake.received().equals(buffer)).toBe(true);
    fake.close();
  });

  it("detecção ⇒ infected com a assinatura", async () => {
    const fake = await startFakeClamd("stream: Win.Test.EICAR_HDB-1 FOUND\0");
    await expect(scanWithClamd(Buffer.from("x"), "127.0.0.1", fake.port)).resolves.toEqual({
      status: "infected",
      signature: "Win.Test.EICAR_HDB-1",
    });
    fake.close();
  });

  it("resposta inesperada do clamd vira erro (nunca 'limpo')", async () => {
    const fake = await startFakeClamd("INSTREAM size limit exceeded. ERROR\0");
    await expect(scanWithClamd(Buffer.from("x"), "127.0.0.1", fake.port)).rejects.toThrow(/inesperada/);
    fake.close();
  });
});

describe("fileScannerService.scanBuffer", () => {
  it("desligado (padrão) ⇒ clean sem tocar na rede", async () => {
    delete process.env.FILE_SCANNER;
    expect(isFileScannerEnabled()).toBe(false);
    await expect(fileScannerService.scanBuffer(Buffer.from("x"))).resolves.toEqual({ status: "clean" });
  });

  it("ligado e clamd fora do ar ⇒ 503 (fail-closed), nunca aceita sem escanear", async () => {
    process.env.FILE_SCANNER = "clamav";
    process.env.CLAMD_HOST = "127.0.0.1";
    process.env.CLAMD_PORT = "1"; // nada escuta aqui
    await expect(fileScannerService.scanBuffer(Buffer.from("x"))).rejects.toMatchObject({ statusCode: 503, code: "FILE_SCAN_UNAVAILABLE" });
  });

  it("ligado e infectado ⇒ infected", async () => {
    const fake = await startFakeClamd("stream: Eicar-Test-Signature FOUND\0");
    process.env.FILE_SCANNER = "clamav";
    process.env.CLAMD_HOST = "127.0.0.1";
    process.env.CLAMD_PORT = String(fake.port);
    await expect(fileScannerService.scanBuffer(Buffer.from("x"))).resolves.toMatchObject({ status: "infected" });
    fake.close();
  });
});
