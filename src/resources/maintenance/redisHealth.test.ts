import { describe, expect, it, vi } from "vitest";
import {
  HEALTH_LOG_INTERVAL_MS,
  buildRedisHealthSnapshot,
  createRedisHealthMonitor,
  evaluateRedisHealth,
  parseRedisInfo,
  shouldLogFinding,
  type RedisHealthFinding,
  type RedisHealthSnapshot,
} from "./redisHealth";

// Saída REAL (campos relevantes) do INFO do Redis Cloud do projeto, medida em 2026-09-30: política noeviction, sem AOF,
// último snapshot RDB em 2026-08-01 e `maxmemory` ausente/zero (o Redis Cloud não o informa).
const MEMORY_INFO = [
  "# Memory",
  "used_memory:6804000",
  "used_memory_human:6.49M",
  "maxmemory:0",
  "maxmemory_policy:noeviction",
  "",
].join("\r\n");
const PERSISTENCE_INFO = ["# Persistence", "loading:0", "rdb_changes_since_last_save:808042", "rdb_last_save_time:1785555588", "aof_enabled:0", ""].join("\r\n");

const NOW = new Date("2026-09-30T12:00:00.000Z");
const MB = 1024 * 1024;

const snapshot = (over: Partial<RedisHealthSnapshot> = {}): RedisHealthSnapshot => ({
  policy: "noeviction",
  usedBytes: 6 * MB,
  maxBytes: 30 * MB,
  usedRatio: 0.2,
  aofEnabled: true,
  rdbLastSaveAt: null,
  ...over,
});

describe("parseRedisInfo", () => {
  it("ignora comentários de seção e linhas sem ':', e tolera CRLF", () => {
    const parsed = parseRedisInfo(MEMORY_INFO);
    expect(parsed).toMatchObject({ used_memory: "6804000", maxmemory: "0", maxmemory_policy: "noeviction" });
    expect(parsed["# Memory"]).toBeUndefined();
  });
  it("valor com ':' (ex.: keyspace) mantém o resto da linha", () => {
    expect(parseRedisInfo("db0:keys=1120,expires=16,avg_ttl=17953")).toEqual({ db0: "keys=1120,expires=16,avg_ttl=17953" });
  });
});

describe("buildRedisHealthSnapshot", () => {
  it("usa o teto configurado quando o Redis informa maxmemory=0 (caso do Redis Cloud)", () => {
    const snap = buildRedisHealthSnapshot(MEMORY_INFO, PERSISTENCE_INFO, 30);
    expect(snap.policy).toBe("noeviction");
    expect(snap.usedBytes).toBe(6_804_000);
    expect(snap.maxBytes).toBe(30 * MB);
    expect(snap.usedRatio).toBeCloseTo(6_804_000 / (30 * MB), 5);
    expect(snap.aofEnabled).toBe(false);
    expect(snap.rdbLastSaveAt?.toISOString()).toBe("2026-08-01T03:39:48.000Z");
  });
  it("prefere o maxmemory informado pelo próprio Redis", () => {
    const memory = MEMORY_INFO.replace("maxmemory:0", `maxmemory:${100 * MB}`);
    expect(buildRedisHealthSnapshot(memory, PERSISTENCE_INFO, 30).maxBytes).toBe(100 * MB);
  });
  it("REDIS_MAX_MEMORY_MB=0 desliga o percentual", () => {
    const snap = buildRedisHealthSnapshot(MEMORY_INFO, PERSISTENCE_INFO, 0);
    expect(snap.maxBytes).toBeNull();
    expect(snap.usedRatio).toBeNull();
  });
  it("campos ausentes viram null (sem lançar)", () => {
    expect(buildRedisHealthSnapshot("", "", 30)).toMatchObject({ policy: null, usedBytes: null, usedRatio: null, aofEnabled: null, rdbLastSaveAt: null });
  });
});

describe("evaluateRedisHealth", () => {
  it("o Redis real do projeto: só o aviso informativo de falta de persistência", () => {
    const findings = evaluateRedisHealth(buildRedisHealthSnapshot(MEMORY_INFO, PERSISTENCE_INFO, 30), NOW);
    expect(findings.map((f) => [f.code, f.level])).toEqual([["no_persistence", "info"]]);
  });
  it("política diferente de noeviction é crítica", () => {
    const findings = evaluateRedisHealth(snapshot({ policy: "volatile-lru" }), NOW);
    expect(findings).toEqual([expect.objectContaining({ code: "policy_not_noeviction", level: "critical" })]);
    expect(findings[0].message).toContain("volatile-lru");
  });
  it("memória: < 75% ok, ≥ 75% alerta, ≥ 90% crítico", () => {
    expect(evaluateRedisHealth(snapshot({ usedRatio: 0.74, usedBytes: 22.2 * MB }), NOW)).toEqual([]);
    expect(evaluateRedisHealth(snapshot({ usedRatio: 0.75, usedBytes: 22.5 * MB }), NOW).map((f) => f.code)).toEqual(["memory_high"]);
    expect(evaluateRedisHealth(snapshot({ usedRatio: 0.9, usedBytes: 27 * MB }), NOW).map((f) => [f.code, f.level])).toEqual([["memory_critical", "critical"]]);
  });
  it("a mensagem de memória mostra usado, teto e percentual", () => {
    const [finding] = evaluateRedisHealth(snapshot({ usedRatio: 0.8, usedBytes: 24 * MB }), NOW);
    expect(finding.message).toContain("24.0 MB de 30.0 MB (80%)");
  });
  it("com AOF ligado, ou com snapshot RDB recente, não avisa de persistência", () => {
    expect(evaluateRedisHealth(snapshot({ aofEnabled: true }), NOW)).toEqual([]);
    const fresh = new Date(NOW.getTime() - 60 * 60 * 1000);
    expect(evaluateRedisHealth(snapshot({ aofEnabled: false, rdbLastSaveAt: fresh }), NOW)).toEqual([]);
  });
  it("AOF desconhecido (null) não gera falso alarme de persistência", () => {
    expect(evaluateRedisHealth(snapshot({ aofEnabled: null }), NOW)).toEqual([]);
  });
  it("acumula achados independentes", () => {
    const codes = evaluateRedisHealth(snapshot({ policy: "allkeys-lru", usedRatio: 0.95, usedBytes: 28.5 * MB, aofEnabled: false }), NOW).map((f) => f.code);
    expect(codes).toEqual(["policy_not_noeviction", "memory_critical", "no_persistence"]);
  });
});

describe("shouldLogFinding", () => {
  const finding = (level: RedisHealthFinding["level"]): RedisHealthFinding => ({ code: "memory_high", level, message: "x" });
  const T = 1_000_000;

  it("loga na primeira vez", () => {
    expect(shouldLogFinding(undefined, finding("warn"), T)).toBe(true);
  });
  it("não repete antes do intervalo; repete depois", () => {
    const prev = { level: "warn" as const, loggedAt: T };
    expect(shouldLogFinding(prev, finding("warn"), T + HEALTH_LOG_INTERVAL_MS - 1)).toBe(false);
    expect(shouldLogFinding(prev, finding("warn"), T + HEALTH_LOG_INTERVAL_MS)).toBe(true);
  });
  it("loga na hora quando piora de nível", () => {
    expect(shouldLogFinding({ level: "warn", loggedAt: T }, finding("critical"), T + 1000)).toBe(true);
  });
  it("informativo nunca se repete depois do 1º aviso (ex.: sem persistência)", () => {
    const prev = { level: "info" as const, loggedAt: T };
    expect(shouldLogFinding(prev, finding("info"), T + 10 * HEALTH_LOG_INTERVAL_MS)).toBe(false);
  });
});

describe("createRedisHealthMonitor", () => {
  const makeLog = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() });
  const clientWith = (memory: string, persistence: string) => ({
    info: vi.fn(async (section: string) => (section === "memory" ? memory : persistence)),
  });

  it("loga o resumo no 1º passe, o aviso de persistência uma vez, e fica quieto depois", async () => {
    const log = makeLog();
    const monitor = createRedisHealthMonitor({ client: clientWith(MEMORY_INFO, PERSISTENCE_INFO), maxMemoryMb: 30, log, now: () => NOW });

    await monitor();
    expect(log.log).toHaveBeenCalledWith(expect.stringContaining("política=noeviction · memória=6.5 MB / 30.0 MB · persistência=RDB"));
    const persistenceLogs = () => log.log.mock.calls.filter(([msg]) => String(msg).includes("sem persistência")).length;
    expect(persistenceLogs()).toBe(1);

    await monitor();
    await monitor();
    expect(persistenceLogs()).toBe(1);
    expect(log.log.mock.calls.filter(([msg]) => String(msg).includes("política=")).length).toBe(1);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it("memória alta vira warn e não se repete a cada 5 min", async () => {
    const log = makeLog();
    const memory = MEMORY_INFO.replace("used_memory:6804000", `used_memory:${24 * MB}`);
    let current = NOW.getTime();
    const monitor = createRedisHealthMonitor({ client: clientWith(memory, PERSISTENCE_INFO), maxMemoryMb: 30, log, now: () => new Date(current) });

    await monitor();
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(log.warn.mock.calls[0][0]).toContain("Memória do Redis alta");

    current += 5 * 60 * 1000;
    await monitor();
    expect(log.warn).toHaveBeenCalledTimes(1);

    current += HEALTH_LOG_INTERVAL_MS;
    await monitor();
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it("política errada é avisada de imediato", async () => {
    const log = makeLog();
    const memory = MEMORY_INFO.replace("noeviction", "allkeys-lru");
    const monitor = createRedisHealthMonitor({ client: clientWith(memory, PERSISTENCE_INFO), maxMemoryMb: 30, log, now: () => NOW });
    const findings = await monitor();
    expect(findings.map((f) => f.code)).toContain("policy_not_noeviction");
    expect(log.warn.mock.calls.some(([msg]) => String(msg).includes("allkeys-lru"))).toBe(true);
  });

  it("falha ao ler o INFO só vira log de erro — nunca lança", async () => {
    const log = makeLog();
    const client = { info: vi.fn(async () => { throw new Error("read ECONNRESET"); }) };
    const monitor = createRedisHealthMonitor({ client, maxMemoryMb: 30, log, now: () => NOW });

    await expect(monitor()).resolves.toEqual([]);
    expect(log.error).toHaveBeenCalledTimes(1);
  });
});
