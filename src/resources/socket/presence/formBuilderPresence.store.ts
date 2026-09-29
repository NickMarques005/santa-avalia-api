/**
 * Presença efêmera de sessões ativas no Form Builder — em memória local do
 * processo, mesmo padrão de eventPresence.store.ts/collaborationPresence.store.ts.
 * Sem escopo de eventId: aqui a contagem é da plataforma inteira (banner do
 * Form Builder overview conta forms sendo editados AGORA, de qualquer
 * form/dono).
 *
 * Dedup por formId, não por usuário/socket: o número exposto é "quantos
 * forms distintos têm alguém editando agora" — múltiplos sockets no mesmo
 * form (co-edição ou várias abas do mesmo usuário) contam como 1.
 *
 * Igual eventPresence.store.ts: só funciona com Socket.IO numa única
 * instância — sem adapter compartilhado (ex: @socket.io/redis-adapter)
 * configurado hoje, então escalar horizontalmente faria cada processo ver só
 * uma fração das sessões reais.
 */

// formId -> Set<socketId>
const socketsByForm = new Map<string, Set<string>>();
// socketId -> Set<formId> — índice reverso pra limpar tudo no disconnect,
// que não sabe de quais forms aquele socket tinha aberto.
const formsBySocket = new Map<string, Set<string>>();

/** Retorna `true` quando este é o primeiro socket a abrir este form (mudou a contagem). */
export const join = (formId: string, socketId: string): boolean => {
  let sockets = socketsByForm.get(formId);
  const isNewForm = !sockets;
  if (!sockets) {
    sockets = new Set();
    socketsByForm.set(formId, sockets);
  }
  sockets.add(socketId);

  let forms = formsBySocket.get(socketId);
  if (!forms) {
    forms = new Set();
    formsBySocket.set(socketId, forms);
  }
  forms.add(formId);

  return isNewForm;
};

/** Retorna `true` quando essa era a última sessão ativa deste form (mudou a contagem). */
export const leave = (formId: string, socketId: string): boolean => {
  const sockets = socketsByForm.get(formId);
  if (!sockets?.has(socketId)) return false;

  sockets.delete(socketId);
  const removed = sockets.size === 0;
  if (removed) socketsByForm.delete(formId);

  const forms = formsBySocket.get(socketId);
  forms?.delete(formId);
  if (forms?.size === 0) formsBySocket.delete(socketId);

  return removed;
};

/** Cobre fechar aba/perda de rede/crash. Retorna `true` se a contagem de forms ativos mudou. */
export const removeSocket = (socketId: string): boolean => {
  const forms = formsBySocket.get(socketId);
  if (!forms) return false;

  let changed = false;
  for (const formId of Array.from(forms)) {
    if (leave(formId, socketId)) changed = true;
  }
  return changed;
};

export const getActiveFormsCount = (): number => socketsByForm.size;
