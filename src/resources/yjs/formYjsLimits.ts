/**
 * Limites de proteção do servidor Yjs: 5 conexões
 * simultâneas por usuário, 50 mensagens/s por conexão. Ambos são *log-only*
 * — nunca desconectam ninguém, só avisam no log pra investigação futura.
 */

const MAX_CONNECTIONS_PER_USER = 5;
const MAX_MESSAGES_PER_SECOND = 50;

const connectionsByUser = new Map<string, number>();

export function registerUserConnection(uid: string): void {
  const next = (connectionsByUser.get(uid) ?? 0) + 1;
  connectionsByUser.set(uid, next);
  if (next > MAX_CONNECTIONS_PER_USER) {
    console.warn(
      `(Yjs) Usuário ${uid} excedeu o limite de ${MAX_CONNECTIONS_PER_USER} conexões Yjs simultâneas (atual: ${next}).`,
    );
  }
}

// Remove a contagem de conexões do usuário, se houver. Se não houver mais conexões, remove o usuário do mapa.
export function unregisterUserConnection(uid: string): void {
  const current = connectionsByUser.get(uid);
  if (!current) return;
  if (current <= 1) connectionsByUser.delete(uid);
  else connectionsByUser.set(uid, current - 1);
}

/** Um por conexão — mede mensagens/s recebidas por esse socket específico. */
export class MessageRateTracker {
  private bucket = 0;
  private count = 0;
  private warnedForBucket = false;

  constructor(
    private readonly uid: string,
    private readonly formId: string,
  ) {}

  recordMessage(): void {
    const currentBucket = Math.floor(Date.now() / 1000);
    if (currentBucket !== this.bucket) {
      this.bucket = currentBucket;
      this.count = 0;
      this.warnedForBucket = false;
    }
    this.count += 1;
    if (this.count > MAX_MESSAGES_PER_SECOND && !this.warnedForBucket) {
      this.warnedForBucket = true;
      console.warn(
        `(Yjs) Conexão de ${this.uid} no form ${this.formId} excedeu ${MAX_MESSAGES_PER_SECOND} mensagens/s.`,
      );
    }
  }
}
