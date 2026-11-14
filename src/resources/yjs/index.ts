import { Server as HttpServer } from "http";
import { Server as HttpsServer } from "https";
import { Duplex } from "stream";
import WebSocket, { WebSocketServer } from "ws";
import {
  authenticateFormYjsHandshake,
  FormYjsAuthContext,
  YJS_FORMS_PATH_PREFIX,
} from "./formYjsAuth";
import {
  closeConnection,
  getOrCreateFormDoc,
  handleMessage,
  registerConnection,
} from "./formYjsDoc";
import {
  MessageRateTracker,
  registerUserConnection,
  unregisterUserConnection,
} from "./formYjsLimits";

const STATUS_TEXT: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  500: "Internal Server Error",
};

function rejectUpgrade(socket: Duplex, status: number, reason: string): void {
  const statusText = STATUS_TEXT[status] ?? "Error";
  const body = Buffer.from(reason, "utf-8");
  const response =
    `HTTP/1.1 ${status} ${statusText}\r\n` +
    `Content-Type: text/plain; charset=utf-8\r\n` +
    `Content-Length: ${body.length}\r\n` +
    `Connection: close\r\n\r\n`;
  // `.end()` flusha a resposta antes de fechar — `.destroy()` logo após
  // `.write()` corta a conexão antes do client ler nada (vira "socket hang
  // up" em vez do status HTTP real).
  socket.end(Buffer.concat([Buffer.from(response, "utf-8"), body]));
}

function toUint8Array(data: WebSocket.RawData): Uint8Array {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(0);
}

async function onConnection(
  ws: WebSocket,
  context: FormYjsAuthContext,
): Promise<void> {
  registerUserConnection(context.uid);
  const doc = await getOrCreateFormDoc(context.formId, context.eventId);
  if (context.canEdit) doc.editingUids.add(context.uid); // só quem edita conta como editor do form
  registerConnection(doc, ws, { readOnly: !context.canEdit });

  const rateTracker = new MessageRateTracker(context.uid, context.formId);
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    unregisterUserConnection(context.uid);
    closeConnection(doc, ws);
  };

  ws.on("message", (data) => {
    rateTracker.recordMessage();
    try {
      handleMessage(doc, ws, toUint8Array(data));
    } catch (err) {
      console.error(
        `(Yjs) Erro ao processar mensagem do form ${context.formId}:`,
        err,
      );
    }
  });
  ws.on("close", cleanup);
  ws.on("error", (err) => {
    console.error(`(Yjs) Erro na conexão do form ${context.formId}:`, err);
    cleanup();
  });
}

/**
 * Servidor Yjs (`/yjs/forms/:formId`) — roda no mesmo `http.Server`/processo
 * do resto da API. Registra seu próprio listener de `upgrade`, filtrando por path antes de qualquer
 * checagem — requests que não batem no prefixo são ignorados aqui e caem
 * pro listener do Socket.io (engine.io), que convive no mesmo servidor.
 */
export const initializeFormYjsServer = (
  server: HttpServer | HttpsServer,
): void => {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    if (!request.url || !request.url.startsWith(YJS_FORMS_PATH_PREFIX)) return;

    // Socket cru (fora do gerenciamento do http.Server) — um disconnect
    // abrupto do client durante o handshake (ex: fecha a aba antes da
    // resposta de rejeição terminar de ser enviada) emite ECONNRESET aqui.
    // Sem esse listener, o 'error' não tratado sobe e derruba o processo
    // inteiro (sem handler global de uncaughtException no projeto).
    socket.on("error", (err) => {
      console.error("(Yjs) Erro no socket de upgrade:", err.message);
    });

    authenticateFormYjsHandshake(request)
      .then((result) => {
        if (!result.ok) {
          console.warn(
            `(Yjs) Handshake rejeitado [${result.status}] url="${request.url}": ${result.reason}`,
          );
          rejectUpgrade(socket, result.status, result.reason);
          return;
        }
        console.log(
          `(Yjs) Handshake aceito: uid=${result.context.uid} form=${result.context.formId}`,
        );
        wss.handleUpgrade(request, socket, head, (ws) => {
          console.log(
            `(Yjs) Conexão estabelecida: form=${result.context.formId}`,
          );
          onConnection(ws, result.context).catch((err) => {
            console.error("(Yjs) Erro ao inicializar conexão:", err);
            try {
              ws.close();
            } catch {
              // sem-ops
            }
          });
        });
      })
      .catch((err) => {
        console.error("(Yjs) Erro no handshake:", err);
        rejectUpgrade(socket, 500, "Erro interno.");
      });
  });

  console.log(
    "✅ Servidor Yjs (Form Builder) inicializado em /yjs/forms/:formId",
  );
};
