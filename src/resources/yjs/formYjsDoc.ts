import { randomUUID } from "crypto";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import WebSocket from "ws";
import { IFormSection } from "@app-types/models/form.model.types";
import { FormModel } from "@domains/forms/models/form.model";
import { isFormStructureLocked } from "@domains/forms/helpers/formStructureLock.helper";
import { hydrateSectionsYMap, IMAGE_RESOLVE_ORIGIN } from "./formYjsSchema";
import { flushFormPersistence, scheduleFormPersistence } from "./formYjsPersistence";

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_QUERY_AWARENESS = 3;
/** Mensagem própria (fora do y-protocols): época do doc — espelhada em `formYjsConnection.ts` no front. */
const MESSAGE_DOC_EPOCH = 10;

/** Um `WSSharedDoc` por `formId` ativo — criado na 1ª conexão, destruído (após flush) na última desconexão. */
const docs = new Map<string, WSSharedDoc>();

export class WSSharedDoc extends Y.Doc {
  readonly formId: string;
  readonly eventId: string;
  readonly awareness: Awareness;
  /** Conexões ativas -> clientIDs de awareness que essa conexão controla (pra limpeza no disconnect). */
  readonly conns = new Map<WebSocket, Set<number>>();
  /** Conexões sem permissão de editar (`canManageResources`): recebem o doc e presença, edições delas são descartadas. */
  readonly readOnlyConns = new Set<WebSocket>();
  /**
   * Identidade desta instância do doc. Cada hidratação do Mongo cria itens Yjs NOVOS: um cliente com o Y.Doc de uma
   * instância anterior (reconexão depois do doc ser reciclado) mesclaria itens que o servidor não tem, e as edições
   * dele em cima desses itens ficariam pendentes aqui para sempre (nunca persistidas). O cliente recebe a época antes
   * do sync e, se ela mudou, descarta o Y.Doc local e reconecta do zero.
   */
  readonly epoch = randomUUID();
  /** Só depois de hidratado do Mongo é que updates viram gatilho de persistência (evita persistir a própria hidratação inicial). */
  private ready = false;
  /** uids de todo mundo que já se conectou nesta sessão do doc — persistido em `Form.editorIds` a cada ciclo (RDN Fase O, §3). Só acumula, nunca remove num disconnect. */
  readonly editingUids = new Set<string>();
  /**
   * Form fora de `draft` (publicado/arquivado): estrutura congelada. Updates de clientes são
   * descartados em `handleMessage` (awareness/presença seguem funcionando) e `persistFormDoc`
   * não grava. Mantido em dia por `getOrCreateFormDoc` e `syncFormDocLock` (transições de status).
   */
  readOnly = false;

  constructor(formId: string, eventId: string) {
    super({ gc: true });
    this.formId = formId;
    this.eventId = eventId;
    this.awareness = new Awareness(this);
    this.awareness.setLocalState(null);

    this.awareness.on(
      "update",
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changedClients = added.concat(updated, removed);
        if (origin instanceof WebSocket) {
          const controlled = this.conns.get(origin);
          if (controlled) {
            added.forEach((clientID) => controlled.add(clientID));
            removed.forEach((clientID) => controlled.delete(clientID));
          }
        }

        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(encoder, encodeAwarenessUpdate(this.awareness, changedClients));
        const message = encoding.toUint8Array(encoder);
        this.conns.forEach((_ids, conn) => send(conn, message));
      },
    );

    this.on("update", (update: Uint8Array, origin: unknown) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const message = encoding.toUint8Array(encoder);
      this.conns.forEach((_ids, conn) => {
        if (conn !== origin) send(conn, message);
      });

      // A correção de imagem pós-persistência (applyResolvedSectionImages)
      // também é uma transação Yjs — precisa ser propagada aos clients
      // (bloco acima), mas não reagenda outro ciclo de persistência: o
      // ciclo que acabou de rodar já gravou esse mesmo estado no Mongo.
      if (this.ready && origin !== IMAGE_RESOLVE_ORIGIN) scheduleFormPersistence(this);
    });
  }

  markReady(): void {
    this.ready = true;
  }
}

function send(conn: WebSocket, message: Uint8Array): void {
  if (conn.readyState !== WebSocket.OPEN) return;
  try {
    conn.send(message);
  } catch (err) {
    console.error("(Yjs) Falha ao enviar mensagem para conexão:", err);
  }
}

export async function getOrCreateFormDoc(formId: string, eventId: string): Promise<WSSharedDoc> {
  const existing = docs.get(formId);
  if (existing) return existing;

  const doc = new WSSharedDoc(formId, eventId);
  docs.set(formId, doc);

  // Revisão aberta: o builder edita o RASCUNHO (o form publicado segue intacto para os avaliadores).
  const form = await FormModel.findById(formId).select("+revisionDraft").lean();
  const draft = form?.revisionState ? form.revisionDraft : null;
  hydrateSectionsYMap(doc, ((draft?.sections ?? form?.sections ?? []) as IFormSection[]));
  doc.readOnly = draft ? false : isFormStructureLocked(form?.status);
  doc.markReady();

  return doc;
}

/** Atualiza o congelamento do doc ativo (se houver) quando o status do form muda — no-op sem sessão aberta. */
export function syncFormDocLock(formId: string, status: string): void {
  const doc = docs.get(formId);
  if (doc) doc.readOnly = isFormStructureLocked(status);
}

/**
 * Evento encerrado/cancelado: quem já estava no builder perde a edição na hora (conexões novas já entram só leitura
 * pelo handshake). Por conexão, não no doc — se o evento for reaberto, quem reconectar volta a editar.
 */
export function revokeEventFormDocsEditing(eventId: string): void {
  for (const doc of docs.values()) {
    if (doc.eventId !== eventId) continue;
    for (const conn of doc.conns.keys()) doc.readOnlyConns.add(conn);
  }
}

/** Revisão aberta/fechada: liga/desliga a edição do doc ativo (se houver). */
export function setFormDocReadOnly(formId: string, readOnly: boolean): void {
  const doc = docs.get(formId);
  if (doc) doc.readOnly = readOnly;
}

/**
 * Congela o doc ativo (updates de clientes passam a ser descartados) e grava o que estava pendente — depois disto
 * nenhuma persistência está em voo nem pode ser agendada. Usado antes de publicar/descartar uma revisão.
 */
export async function freezeAndFlushFormDoc(formId: string): Promise<void> {
  const doc = docs.get(formId);
  if (!doc) return;
  doc.readOnly = true;
  await flushFormPersistence(doc);
}

/**
 * Revisão descartada: substitui o conteúdo do doc ativo (o rascunho) pela versão publicada NUMA TRANSAÇÃO do próprio
 * doc — chega aos clientes como update remoto comum. Derrubar o doc não serve: o y-websocket reconecta com o Y.Doc
 * local (que ainda tem o rascunho) e o merge CRDT juntaria rascunho + publicado. A persistência que essa transação
 * agenda é ignorada (form publicado sem revisão = estrutura congelada).
 */
export function rehydrateFormDoc(formId: string, sections: IFormSection[], readOnly: boolean): void {
  const doc = docs.get(formId);
  if (!doc) return;
  hydrateSectionsYMap(doc, sections);
  doc.readOnly = readOnly;
}

/** Grava já a árvore pendente do doc ativo (se houver) — chamado antes de publicar, que congela a estrutura. */
export async function flushActiveFormDoc(formId: string): Promise<void> {
  const doc = docs.get(formId);
  if (doc) await flushFormPersistence(doc);
}

export function registerConnection(doc: WSSharedDoc, conn: WebSocket, opts: { readOnly?: boolean } = {}): void {
  doc.conns.set(conn, new Set()); // conexão recém-registrada ainda não controla nenhum clientID de awareness
  if (opts.readOnly) doc.readOnlyConns.add(conn);

  // Época ANTES do sync: o cliente precisa decidir se o Y.Doc local ainda é desta instância antes de mesclar.
  const epochEncoder = encoding.createEncoder();
  encoding.writeVarUint(epochEncoder, MESSAGE_DOC_EPOCH);
  encoding.writeVarString(epochEncoder, doc.epoch);
  encoding.writeVarUint(epochEncoder, opts.readOnly ? 0 : 1); // pode editar? — o builder trava a estrutura se não

  send(conn, encoding.toUint8Array(epochEncoder));

  // Envia o estado atual do doc e do awareness para a conexão recém-registrada.

  const syncEncoder = encoding.createEncoder();
  encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
  syncProtocol.writeSyncStep1(syncEncoder, doc);
  send(conn, encoding.toUint8Array(syncEncoder));

  const awarenessStates = doc.awareness.getStates();

  if (awarenessStates.size > 0) {
    const awarenessEncoder = encoding.createEncoder();
    encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
      awarenessEncoder,
      encodeAwarenessUpdate(doc.awareness, Array.from(awarenessStates.keys())),
    );

    send(conn, encoding.toUint8Array(awarenessEncoder));
  }
}

/// Recebe uma mensagem de um client e a processa, possivelmente enviando respostas de volta.
export function handleMessage(doc: WSSharedDoc, conn: WebSocket, data: Uint8Array): void {
  const decoder = decoding.createDecoder(data);
  const encoder = encoding.createEncoder();
  const messageType = decoding.readVarUint(decoder);

  switch (messageType) {
    case MESSAGE_SYNC: {
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      if (doc.readOnly || doc.readOnlyConns.has(conn)) {
        // Congelado: o cliente ainda pode PEDIR o estado (SyncStep1 → responde com SyncStep2),
        // mas SyncStep2/Update dele (edições) são descartados.
        const syncType = decoding.readVarUint(decoder);
        if (syncType === syncProtocol.messageYjsSyncStep1) syncProtocol.readSyncStep1(decoder, encoder, doc);
      } else {
        syncProtocol.readSyncMessage(decoder, encoder, doc, conn);
        // Update que depende de itens que este doc não tem fica pendente (não entra no estado nem é persistido).
        if (doc.store.pendingStructs) {
          console.warn(`(Yjs) Form ${doc.formId}: update de cliente pendente (itens ausentes no doc) — edição não persistida.`);
        }
      }
      if (encoding.length(encoder) > 1) send(conn, encoding.toUint8Array(encoder));
      break;
    }
    case MESSAGE_AWARENESS: {
      applyAwarenessUpdate(doc.awareness, decoding.readVarUint8Array(decoder), conn);
      break;
    }
    case MESSAGE_QUERY_AWARENESS: {
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        encodeAwarenessUpdate(doc.awareness, Array.from(doc.awareness.getStates().keys())),
      );
      send(conn, encoding.toUint8Array(encoder));
      break;
    }
    default:
      console.warn(`(Yjs) Tipo de mensagem desconhecido: ${messageType}`);
  }
}

/// Fecha a conexão e remove o clientID de awareness que ela controlava (se houver).
export function closeConnection(doc: WSSharedDoc, conn: WebSocket): void {
  const controlledIds = doc.conns.get(conn);
  doc.conns.delete(conn);
  doc.readOnlyConns.delete(conn);

  if (controlledIds && controlledIds.size > 0) {
    removeAwarenessStates(doc.awareness, Array.from(controlledIds), null);
  }

  try {
    conn.close();
  } catch {
    // conexão já pode estar fechada — sem-ops.
  }

  // Se não houver mais conexões ativas, remove o doc da memória e persiste o estado final no Mongo.
  if (doc.conns.size === 0) {
    docs.delete(doc.formId);
    flushFormPersistence(doc).catch((err) => {
      console.error(`(Yjs) Falha ao persistir form ${doc.formId} no flush final:`, err);
    });
  }
}
