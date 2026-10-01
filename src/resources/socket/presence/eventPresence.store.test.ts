import { beforeEach, describe, expect, it } from "vitest";
import {
  PRESENCE_STALE_MS,
  PresenceRedis,
  createEventPresenceStore,
  lastSeenKey,
  presenceKey,
} from "./eventPresence.store";

/** Redis de brinquedo (hashes em memória) — só o que o store usa. Dois stores sobre o MESMO fake = duas instâncias da API. */
const createFakeRedis = () => {
  const hashes = new Map<string, Map<string, string>>();
  const ttls = new Map<string, number>();
  const redis: PresenceRedis = {
    hset: async (key, field, value) => {
      if (!hashes.has(key)) hashes.set(key, new Map());
      hashes.get(key)!.set(field, value);
    },
    hdel: async (key, ...fields) => {
      for (const field of fields) hashes.get(key)?.delete(field);
    },
    hgetall: async (key) => Object.fromEntries(hashes.get(key) ?? []),
    expire: async (key, seconds) => {
      ttls.set(key, seconds);
    },
  };
  return { redis, hashes, ttls, flush: () => hashes.clear() };
};

const SEC = 1000;
const ana = { id: "u-ana", name: "Ana", avatar: null };
const bruno = { id: "u-bruno", name: "Bruno", avatar: "https://img/bruno.png" };

let clock = 1_800_000_000_000;
let fake: ReturnType<typeof createFakeRedis>;
const makeStore = (shared = fake) => createEventPresenceStore({ redis: () => shared.redis, now: () => clock });

beforeEach(() => {
  clock = 1_800_000_000_000;
  fake = createFakeRedis();
});

describe("presença: entrar e sair", () => {
  it("lista quem está online, ordenado por nome, e conta usuários (não sockets)", async () => {
    const store = makeStore();
    await store.addPresence("ev1", bruno, "s-b1");
    await store.addPresence("ev1", ana, "s-a1");
    await store.addPresence("ev1", ana, "s-a2"); // 2ª aba da Ana

    const snapshot = await store.getPresenceSnapshot("ev1");
    expect(snapshot.onlineCount).toBe(2);
    expect(snapshot.onlineMembers).toEqual([ana, bruno]);
  });

  it("só sai quando o ÚLTIMO socket do usuário fecha", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");
    await store.addPresence("ev1", ana, "s-a2");

    await store.removeSocket("s-a1");
    expect((await store.getPresenceSnapshot("ev1")).onlineCount).toBe(1);

    await store.removeSocket("s-a2");
    expect(await store.getPresenceSnapshot("ev1")).toEqual({ onlineCount: 0, onlineMembers: [] });
  });

  it("removeSocket devolve só os eventos que mudaram; com eventId remove apenas aquele", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");
    await store.addPresence("ev2", ana, "s-a1");

    expect(await store.removeSocket("s-a1", "ev1")).toEqual(["ev1"]);
    expect((await store.getPresenceSnapshot("ev2")).onlineCount).toBe(1);
    expect(await store.removeSocket("s-a1", "ev1")).toEqual([]); // já tinha saído
    expect(await store.removeSocket("s-a1")).toEqual(["ev2"]);
    expect(await store.removeSocket("socket-desconhecido")).toEqual([]);
  });

  it("eventos são independentes entre si", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");
    await store.addPresence("ev2", bruno, "s-b1");

    expect((await store.getPresenceSnapshot("ev1")).onlineMembers).toEqual([ana]);
    expect((await store.getPresenceSnapshot("ev2")).onlineMembers).toEqual([bruno]);
  });

  it("define TTL nos dois hashes (nada fica para sempre no Redis)", async () => {
    await makeStore().addPresence("ev1", ana, "s-a1");
    expect(fake.ttls.get(presenceKey("ev1"))).toBeGreaterThan(0);
    expect(fake.ttls.get(lastSeenKey("ev1"))).toBeGreaterThan(fake.ttls.get(presenceKey("ev1"))!);
  });
});

describe("várias instâncias da API (o motivo do Redis)", () => {
  it("cada instância enxerga os sockets da outra", async () => {
    const instanceA = makeStore();
    const instanceB = makeStore();
    await instanceA.addPresence("ev1", ana, "s-a1");
    await instanceB.addPresence("ev1", bruno, "s-b1");

    expect((await instanceA.getPresenceSnapshot("ev1")).onlineMembers).toEqual([ana, bruno]);
    expect((await instanceB.getPresenceSnapshot("ev1")).onlineMembers).toEqual([ana, bruno]);
  });

  it("um usuário com abas em duas instâncias conta 1 e só sai quando as duas fecham", async () => {
    const instanceA = makeStore();
    const instanceB = makeStore();
    await instanceA.addPresence("ev1", ana, "s-a1");
    await instanceB.addPresence("ev1", ana, "s-a2");

    expect((await instanceA.getPresenceSnapshot("ev1")).onlineCount).toBe(1);
    await instanceA.removeSocket("s-a1");
    expect((await instanceB.getPresenceSnapshot("ev1")).onlineCount).toBe(1);
    await instanceB.removeSocket("s-a2");
    expect((await instanceB.getPresenceSnapshot("ev1")).onlineCount).toBe(0);
  });
});

describe("quando ninguém avisa que saiu (instância caiu, Redis zerado)", () => {
  it("campo com mais de PRESENCE_STALE_MS é ignorado na leitura e apagado pelo purgeStale", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");

    clock += PRESENCE_STALE_MS - SEC;
    expect((await store.getPresenceSnapshot("ev1")).onlineCount).toBe(1);
    expect(await store.purgeStale("ev1")).toBe(false);

    clock += 2 * SEC;
    expect((await store.getPresenceSnapshot("ev1")).onlineCount).toBe(0);
    expect(await store.purgeStale("ev1")).toBe(true);
    expect(fake.hashes.get(presenceKey("ev1"))?.size ?? 0).toBe(0);
    expect(await store.purgeStale("ev1")).toBe(false);
  });

  it("campos ilegíveis não derrubam a leitura e são varridos", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");
    await fake.redis.hset(presenceKey("ev1"), "u-x:s-x", "{não é json");

    expect((await store.getPresenceSnapshot("ev1")).onlineMembers).toEqual([ana]);
    expect(await store.purgeStale("ev1")).toBe(true);
  });

  it("o batimento reconstrói a presença depois de um Redis zerado", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");
    await store.addPresence("ev2", bruno, "s-b1");

    fake.flush(); // Redis reiniciou sem persistência
    expect((await store.getPresenceSnapshot("ev1")).onlineCount).toBe(0);

    clock += 30 * SEC;
    expect(await store.refreshLocalPresence()).toBe(2);
    expect((await store.getPresenceSnapshot("ev1")).onlineMembers).toEqual([ana]);
    expect((await store.getPresenceSnapshot("ev2")).onlineMembers).toEqual([bruno]);
  });

  it("o batimento renova `at`: quem segue conectado não vence por tempo", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");

    for (let i = 0; i < 6; i += 1) {
      clock += 30 * SEC;
      await store.refreshLocalPresence();
    }
    expect((await store.getPresenceSnapshot("ev1")).onlineCount).toBe(1);
  });

  it("o batimento não ressuscita um socket que já saiu", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");
    await store.removeSocket("s-a1");

    expect(await store.refreshLocalPresence()).toBe(0);
    expect((await store.getPresenceSnapshot("ev1")).onlineCount).toBe(0);
  });

  it("um socket removido DURANTE o batimento não é regravado (sem fantasma)", async () => {
    let hook: (() => Promise<unknown>) | null = null;
    const original = fake.redis.hset;
    fake.redis.hset = async (key, field, value) => {
      const pending = hook;
      hook = null; // uma vez só — o removeSocket também grava lastSeen
      await original(key, field, value);
      if (pending) await pending();
    };

    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");
    await store.addPresence("ev2", ana, "s-a1");

    // na primeira gravação do batimento, o socket sai do ev2 (disconnect no meio do loop)
    hook = () => store.removeSocket("s-a1", "ev2");
    await store.refreshLocalPresence();

    expect((await store.getPresenceSnapshot("ev1")).onlineCount).toBe(1);
    expect((await store.getPresenceSnapshot("ev2")).onlineCount).toBe(0);
  });

  it("o batimento de uma instância não mexe nos sockets de outra", async () => {
    const instanceA = makeStore();
    const instanceB = makeStore();
    await instanceA.addPresence("ev1", ana, "s-a1");
    await instanceB.addPresence("ev1", bruno, "s-b1");

    await instanceA.removeSocket("s-a1");
    await instanceB.refreshLocalPresence();
    expect((await instanceB.getPresenceSnapshot("ev1")).onlineMembers).toEqual([bruno]);
  });
});

describe("visto por último", () => {
  it("guarda o instante da saída, para o alerta de ausência", async () => {
    const store = makeStore();
    await store.addPresence("ev1", ana, "s-a1");
    expect(await store.getLastSeenByUser("ev1")).toEqual({ "u-ana": clock });

    clock += 5 * 60 * SEC;
    await store.removeSocket("s-a1");
    expect(await store.getLastSeenByUser("ev1")).toEqual({ "u-ana": clock });

    clock += 20 * 60 * SEC; // 20 min offline: lastSeen continua na saída
    expect(await store.getLastSeenByUser("ev1")).toEqual({ "u-ana": clock - 20 * 60 * SEC });
  });

  it("evento sem ninguém devolve vazio", async () => {
    expect(await makeStore().getLastSeenByUser("ev-vazio")).toEqual({});
  });
});

describe("getLocalEventIds", () => {
  it("lista só os eventos com socket DESTA instância", async () => {
    const instanceA = makeStore();
    const instanceB = makeStore();
    await instanceA.addPresence("ev1", ana, "s-a1");
    await instanceA.addPresence("ev2", ana, "s-a1");
    await instanceB.addPresence("ev3", bruno, "s-b1");

    expect(instanceA.getLocalEventIds().sort()).toEqual(["ev1", "ev2"]);
    await instanceA.removeSocket("s-a1", "ev1");
    expect(instanceA.getLocalEventIds()).toEqual(["ev2"]);
  });
});
