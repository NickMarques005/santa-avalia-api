
import { Socket } from "socket.io";
import { ExtendedError } from "socket.io/dist/namespace";
import { socketCookieParser } from "../utils/socketCookieParser";
import { firebaseAuthService } from "@resources/firebase";
import { resolveLiveSession } from "@domains/sessions/internal/resolveLiveSession.internal.service";

export const socketAuthMiddleware = async (
  socket: Socket,
  next: (err?: ExtendedError) => void
) => {
  try {
    const cookies = socketCookieParser(socket.handshake.headers.cookie || "");
    const sessionCookie = cookies.__session || cookies.session;

    if (!sessionCookie) {
      return next(new Error("Sessão de autenticação não encontrada."));
    }

    const decodedClaims = await firebaseAuthService.sessionCookies.verifySessionCookie(sessionCookie);

    if (!(await resolveLiveSession(cookies.__sessionId, decodedClaims.uid))) {
      return next(new Error("Sessão encerrada."));
    }

    // Armazena o user no socket
    socket.data.user = decodedClaims;
    next();
  } catch (err) {
    console.error("Erro na autenticação do socket:", err);
    return next(new Error("Sessão inválida ou expirada."));
  }
};