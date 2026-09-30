/**
 * Saúde do Redis (somente LEITURA: `INFO memory` e `INFO persistence`). O plano gratuito do Redis Cloud não
 * permite mudar a política de memória nem ligar persistência, então o app precisa ENXERGAR o risco em vez de
 * descobri-lo quando as escritas começarem a falhar com OOM:
 *  - política diferente de `noeviction`: o BullMQ perde chaves em silêncio sob pressão de memória;
 *  - uso de memória alto: com `noeviction`, cheio = publicar evento/notificar/gerar relatório param de funcionar;
 *  - sem persistência efetiva: um reinício do Redis apaga as filas (o Mongo reconstrói o resto).
 * O Redis Cloud NÃO informa `maxmemory` no INFO, por isso o teto vem de `REDIS_MAX_MEMORY_MB`.
 */

export type RedisHealthLevel = "info" | "warn" | "critical";
export type RedisHealthCode = "policy_not_noeviction" | "memory_high" | "memory_critical" | "no_persistence";

export interface RedisHealthSnapshot {
  policy: string | null;
  usedBytes: number | null;
  /** Teto configurado (`REDIS_MAX_MEMORY_MB`) — `null` se desligado ou se o INFO informar `maxmemory`=0 sem config. */
  maxBytes: number | null;
  usedRatio: number | null;
  aofEnabled: boolean | null;
  rdbLastSaveAt: Date | null;
}

export interface RedisHealthFinding {
  code: RedisHealthCode;
  level: RedisHealthLevel;
  message: string;
}

export const MEMORY_WARN_RATIO = 0.75;
export const MEMORY_CRITICAL_RATIO = 0.9;
/** Snapshot RDB mais antigo que isto conta como "sem persistência efetiva". */
export const RDB_STALE_MS = 24 * 60 * 60 * 1000;
/** O mesmo aviso não é repetido antes disto (a não ser que piore de nível). */
export const HEALTH_LOG_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** `INFO` do Redis → `{ chave: valor }` (ignora comentários `# Seção` e linhas sem `:`). */
export const parseRedisInfo = (text: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf(":");
    if (index > 0) out[line.slice(0, index)] = line.slice(index + 1).trim();
  }
  return out;
};

const toNumber = (value: string | undefined): number | null => {
  if (value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

export const buildRedisHealthSnapshot = (
  memoryInfo: string,
  persistenceInfo: string,
  maxMemoryMb: number,
): RedisHealthSnapshot => {
  const memory = parseRedisInfo(memoryInfo);
  const persistence = parseRedisInfo(persistenceInfo);

  const usedBytes = toNumber(memory.used_memory);
  // Prefere o `maxmemory` do próprio Redis quando ele informa (> 0); senão usa o teto configurado.
  const reportedMax = toNumber(memory.maxmemory);
  const maxBytes = reportedMax && reportedMax > 0 ? reportedMax : maxMemoryMb > 0 ? maxMemoryMb * 1024 * 1024 : null;

  const rdbSeconds = toNumber(persistence.rdb_last_save_time);
  return {
    policy: memory.maxmemory_policy ?? null,
    usedBytes,
    maxBytes,
    usedRatio: usedBytes !== null && maxBytes ? usedBytes / maxBytes : null,
    aofEnabled: persistence.aof_enabled === undefined ? null : persistence.aof_enabled === "1",
    rdbLastSaveAt: rdbSeconds && rdbSeconds > 0 ? new Date(rdbSeconds * 1000) : null,
  };
};

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export const evaluateRedisHealth = (snapshot: RedisHealthSnapshot, now: Date = new Date()): RedisHealthFinding[] => {
  const findings: RedisHealthFinding[] = [];

  if (snapshot.policy && snapshot.policy !== "noeviction") {
    findings.push({
      code: "policy_not_noeviction",
      level: "critical",
      message: `Política de memória do Redis é "${snapshot.policy}" (o BullMQ exige "noeviction"): sob pressão de memória jobs podem sumir em silêncio.`,
    });
  }

  if (snapshot.usedRatio !== null && snapshot.usedBytes !== null && snapshot.maxBytes !== null) {
    const pct = Math.round(snapshot.usedRatio * 100);
    const detail = `${mb(snapshot.usedBytes)} de ${mb(snapshot.maxBytes)} (${pct}%)`;
    if (snapshot.usedRatio >= MEMORY_CRITICAL_RATIO) {
      findings.push({
        code: "memory_critical",
        level: "critical",
        message: `Memória do Redis quase cheia: ${detail}. Com "noeviction", novas escritas (filas, rate limit) vão falhar.`,
      });
    } else if (snapshot.usedRatio >= MEMORY_WARN_RATIO) {
      findings.push({
        code: "memory_high",
        level: "warn",
        message: `Memória do Redis alta: ${detail}. Revise a retenção das filas ou aumente o plano.`,
      });
    }
  }

  const rdbFresh = snapshot.rdbLastSaveAt !== null && now.getTime() - snapshot.rdbLastSaveAt.getTime() < RDB_STALE_MS;
  if (snapshot.aofEnabled === false && !rdbFresh) {
    findings.push({
      code: "no_persistence",
      level: "info",
      message:
        "Redis sem persistência efetiva (AOF desligado e sem snapshot recente): um reinício apaga as filas. " +
        "Eventos, tarefas e relatórios se reconstroem a partir do Mongo; notificações na fila no instante da perda não.",
    });
  }

  return findings;
};

const LEVEL_RANK: Record<RedisHealthLevel, number> = { info: 0, warn: 1, critical: 2 };

/** Decide se um achado deve ser logado agora: 1ª vez, piorou de nível, ou já passou o intervalo. Puro. */
export const shouldLogFinding = (
  previous: { level: RedisHealthLevel; loggedAt: number } | undefined,
  finding: RedisHealthFinding,
  nowMs: number,
  intervalMs: number = HEALTH_LOG_INTERVAL_MS,
): boolean => {
  if (!previous) return true;
  if (LEVEL_RANK[finding.level] > LEVEL_RANK[previous.level]) return true;
  // "info" (ex.: sem persistência) é ruído depois do 1º aviso do boot.
  if (finding.level === "info") return false;
  return nowMs - previous.loggedAt >= intervalMs;
};

interface InfoClient {
  info(section: string): Promise<string>;
}

/**
 * Monitor para o loop de manutenção: lê o INFO, loga um resumo no PRIMEIRO passe e os achados conforme
 * `shouldLogFinding`. Não lança — falha de leitura só vira log.
 */
export const createRedisHealthMonitor = (opts: {
  client: InfoClient;
  maxMemoryMb: number;
  log?: Pick<Console, "log" | "warn" | "error">;
  now?: () => Date;
}) => {
  const log = opts.log ?? console;
  const now = opts.now ?? (() => new Date());
  const logged = new Map<RedisHealthCode, { level: RedisHealthLevel; loggedAt: number }>();
  let first = true;

  return async (): Promise<RedisHealthFinding[]> => {
    let snapshot: RedisHealthSnapshot;
    try {
      const [memory, persistence] = await Promise.all([opts.client.info("memory"), opts.client.info("persistence")]);
      snapshot = buildRedisHealthSnapshot(memory, persistence, opts.maxMemoryMb);
    } catch (err) {
      log.error("❌ (redis-health) Não foi possível ler o INFO do Redis:", err);
      return [];
    }

    if (first) {
      first = false;
      const used = snapshot.usedBytes !== null ? mb(snapshot.usedBytes) : "?";
      const max = snapshot.maxBytes !== null ? ` / ${mb(snapshot.maxBytes)}` : "";
      const persistence = snapshot.aofEnabled ? "AOF" : snapshot.rdbLastSaveAt ? "RDB" : "nenhuma";
      log.log(`🩺 (redis-health) política=${snapshot.policy ?? "?"} · memória=${used}${max} · persistência=${persistence}`);
    }

    const at = now();
    const findings = evaluateRedisHealth(snapshot, at);
    for (const finding of findings) {
      if (!shouldLogFinding(logged.get(finding.code), finding, at.getTime())) continue;
      logged.set(finding.code, { level: finding.level, loggedAt: at.getTime() });
      (finding.level === "info" ? log.log : log.warn)(`⚠️ (redis-health) ${finding.message}`);
    }
    return findings;
  };
};
