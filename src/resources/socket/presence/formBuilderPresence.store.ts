import type { FormPresenceActor } from "@app-types/features/formBuilder/formBuilderPresence.types";

/**
 * Presença efêmera de sessões ativas no Form Builder — em memória local do processo, mesmo padrão de
 * eventPresence.store.ts/collaborationPresence.store.ts. Alimenta:
 * - o banner do overview (quantos forms distintos têm alguém editando agora);
 * - os avatares de quem está editando cada form (listas, pill da sessão, toast "editados agora").
 *
 * Só funciona com Socket.IO numa única instância — sem adapter compartilhado (ex: @socket.io/redis-adapter),
 * escalar horizontalmente faria cada processo ver só uma fração das sessões reais.
 */

interface PresenceEntry {
  actor: FormPresenceActor;
  /** `false`: presença desligada no evento — conta no banner, não aparece como avatar. */
  visible: boolean;
}

// formId -> socketId -> entrada
const entriesByForm = new Map<string, Map<string, PresenceEntry>>();
// socketId -> Set<formId> — índice reverso pra limpar tudo no disconnect.
const formsBySocket = new Map<string, Set<string>>();

export const join = (formId: string, socketId: string, entry: PresenceEntry): void => {
  let entries = entriesByForm.get(formId);
  if (!entries) {
    entries = new Map();
    entriesByForm.set(formId, entries);
  }
  entries.set(socketId, entry);

  let forms = formsBySocket.get(socketId);
  if (!forms) {
    forms = new Set();
    formsBySocket.set(socketId, forms);
  }
  forms.add(formId);
};

/** Retorna `true` se o socket estava neste form. */
export const leave = (formId: string, socketId: string): boolean => {
  const entries = entriesByForm.get(formId);
  if (!entries?.delete(socketId)) return false;
  if (entries.size === 0) entriesByForm.delete(formId);

  const forms = formsBySocket.get(socketId);
  forms?.delete(formId);
  if (forms?.size === 0) formsBySocket.delete(socketId);
  return true;
};

/** Cobre fechar aba/perda de rede/crash. Retorna os forms que o socket tinha abertos. */
export const removeSocket = (socketId: string): string[] => {
  const forms = Array.from(formsBySocket.get(socketId) ?? []);
  forms.forEach((formId) => leave(formId, socketId));
  return forms;
};

export const getActiveFormsCount = (): number => entriesByForm.size;

export const getActiveFormIds = (): string[] => Array.from(entriesByForm.keys());

/** Editores visíveis do form, sem repetir a mesma pessoa (várias abas). */
export const getActors = (formId: string): FormPresenceActor[] => {
  const byId = new Map<string, FormPresenceActor>();
  entriesByForm.get(formId)?.forEach(({ actor, visible }) => {
    if (visible) byId.set(actor.id, actor);
  });
  return Array.from(byId.values());
};
