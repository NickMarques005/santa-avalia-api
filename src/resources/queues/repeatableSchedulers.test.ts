import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Watchdog dos schedulers repetíveis: se o Redis zerar com a API no ar, os schedulers (que vivem nele) somem e só
 * voltariam no próximo boot — `ensureRepeatableSchedulers` os reafirma periodicamente.
 */

const schedulers = vi.hoisted(() => {
  const make = () => vi.fn(async (_opts?: unknown) => undefined);
  return {
    orphanTemp: make(),
    unconfirmedAdmins: make(),
    anonymizeUsers: make(),
    desynced: make(),
    invitations: make(),
    pendingAssets: make(),
    ephemeralReports: make(),
    reportRecords: make(),
    purgeTrashed: make(),
    shareLinks: make(),
    checkSchedules: make(),
  };
});
const redis = vi.hoisted(() => ({ exists: vi.fn(), queues: [] as any[], obliterateError: false }));

vi.mock("./workers/system/cleanupOrphanTempImages/cleanupOrphanTempImages.job", () => ({ scheduleCleanupOrphanTempImagesJob: schedulers.orphanTemp }));
vi.mock("./workers/system/cleanupUnconfirmedAdminUsers/cleanupUnconfirmedAdminUsers.job", () => ({ scheduleCleanupUnconfirmedAdminUsersJob: schedulers.unconfirmedAdmins }));
vi.mock("./workers/system/anonymizeDeletedUsers/anonymizeDeletedUsers.job", () => ({ scheduleAnonymizeDeletedUsersJob: schedulers.anonymizeUsers }));
vi.mock("./workers/system/cleanupDesyncedAccounts/cleanupDesyncedAccounts.job", () => ({ scheduleCleanupDesyncedAccountsJob: schedulers.desynced }));
vi.mock("./workers/system/cleanupExpiredEventInvitations/cleanupExpiredEventInvitations.job", () => ({ scheduleCleanupExpiredEventInvitationsJob: schedulers.invitations }));
vi.mock("./workers/system/cleanupPendingDeletionAssets/cleanupPendingDeletionAssets.job", () => ({ scheduleCleanupPendingDeletionAssetsJob: schedulers.pendingAssets }));
vi.mock("./workers/reports/cleanupEphemeralReports/cleanupEphemeralReports.job", () => ({ scheduleCleanupEphemeralReportsJob: schedulers.ephemeralReports }));
vi.mock("./workers/reports/cleanupExpiredReportRecords/cleanupExpiredReportRecords.job", () => ({ scheduleCleanupExpiredReportRecordsJob: schedulers.reportRecords }));
vi.mock("./workers/reports/purgeTrashedReports/purgeTrashedReports.job", () => ({ schedulePurgeTrashedReportsJob: schedulers.purgeTrashed }));
vi.mock("./workers/reports/cleanupExpiredShareLinks/cleanupExpiredShareLinks.job", () => ({ scheduleCleanupExpiredShareLinksJob: schedulers.shareLinks }));
vi.mock("./workers/reports/checkReportSchedules/checkReportSchedules.job", () => ({ scheduleCheckReportSchedulesJob: schedulers.checkSchedules }));
vi.mock("@resources/database/redis/redis.connection", () => ({ getBullMQRedisConnection: () => ({ exists: redis.exists }) }));
vi.mock("bullmq", () => ({
  Queue: class {
    name: string;
    removeJobScheduler = vi.fn(async () => true);
    obliterate = vi.fn(async () => {
      if (redis.obliterateError) throw new Error("redis fora");
    });
    close = vi.fn(async () => undefined);
    constructor(name: string) {
      this.name = name;
      redis.queues.push(this);
    }
  },
}));

import { ensureRepeatableSchedulers, removeLegacyEventLifecycleReconciler } from "./repeatableSchedulers";

beforeEach(() => {
  vi.clearAllMocks();
  redis.queues.length = 0;
  redis.obliterateError = false;
  redis.exists.mockReset();
});

describe("ensureRepeatableSchedulers", () => {
  it("reafirma os 11 schedulers repetíveis e repassa a opção quiet", async () => {
    expect(await ensureRepeatableSchedulers({ quiet: true })).toBe(11);

    for (const fn of Object.values(schedulers)) {
      expect(fn).toHaveBeenCalledTimes(1);
      expect(fn).toHaveBeenCalledWith({ quiet: true });
    }
  });

  it("sem opções repassa um objeto vazio (loga normalmente no boot)", async () => {
    await ensureRepeatableSchedulers();
    expect(schedulers.checkSchedules).toHaveBeenCalledWith({});
  });

  it("um scheduler que falha (Redis oscilou) não impede os outros; devolve só os reafirmados", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    schedulers.invitations.mockRejectedValueOnce(new Error("read ECONNRESET"));

    expect(await ensureRepeatableSchedulers({ quiet: true })).toBe(10);
    expect(schedulers.checkSchedules).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("cleanup-expired-event-invitations"), expect.any(Error));
    error.mockRestore();
  });

  it("é seguro repetir: chamadas sucessivas só reafirmam (idempotente por desenho)", async () => {
    await ensureRepeatableSchedulers({ quiet: true });
    await ensureRepeatableSchedulers({ quiet: true });
    expect(schedulers.checkSchedules).toHaveBeenCalledTimes(2);
  });
});

describe("removeLegacyEventLifecycleReconciler", () => {
  it("sem a fila legada no Redis: não cria nenhuma Queue (nenhuma escrita)", async () => {
    redis.exists.mockResolvedValue(0);

    expect(await removeLegacyEventLifecycleReconciler()).toBe(false);
    expect(redis.exists).toHaveBeenCalledWith("bull:event-lifecycle-reconciler:meta");
    expect(redis.queues).toHaveLength(0);
  });

  it("com a fila legada: remove o scheduler, obliterate e fecha", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    redis.exists.mockResolvedValue(1);

    expect(await removeLegacyEventLifecycleReconciler()).toBe(true);

    const queue = redis.queues[0];
    expect(queue.name).toBe("event-lifecycle-reconciler");
    expect(queue.removeJobScheduler).toHaveBeenCalledWith("event-lifecycle-reconcile");
    expect(queue.obliterate).toHaveBeenCalledWith({ force: true });
    expect(queue.close).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it("fecha a fila mesmo quando o obliterate falha (e propaga o erro)", async () => {
    redis.exists.mockResolvedValue(1);
    redis.obliterateError = true;

    await expect(removeLegacyEventLifecycleReconciler()).rejects.toThrow("redis fora");
    expect(redis.queues[0].close).toHaveBeenCalledTimes(1);
  });
});
