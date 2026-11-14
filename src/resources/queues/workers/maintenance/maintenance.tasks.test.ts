import { describe, expect, it, vi } from "vitest";
import type { Job } from "bullmq";

const processors = vi.hoisted(() => {
  const make = () => vi.fn(async (_job: unknown) => "ok");
  return {
    orphanTemp: make(),
    pendingAssets: make(),
    unconfirmedAdmins: make(),
    anonymize: make(),
    desynced: make(),
    invitations: make(),
    sampleHealth: make(),
    checkSchedules: make(),
    ephemeral: make(),
    reportRecords: make(),
    purgeTrashed: make(),
    shareLinks: make(),
  };
});

vi.mock("../system/cleanupOrphanTempImages/cleanupOrphanTempImages.processor", () => ({ cleanupOrphanTempImagesProcessor: processors.orphanTemp }));
vi.mock("../system/cleanupPendingDeletionAssets/cleanupPendingDeletionAssets.processor", () => ({ cleanupPendingDeletionAssetsProcessor: processors.pendingAssets }));
vi.mock("../system/cleanupUnconfirmedAdminUsers/cleanupUnconfirmedAdminUsers.processor", () => ({ cleanupUnconfirmedAdminUsersProcessor: processors.unconfirmedAdmins }));
vi.mock("../system/anonymizeDeletedUsers/anonymizeDeletedUsers.processor", () => ({ anonymizeDeletedUsersProcessor: processors.anonymize }));
vi.mock("../system/cleanupDesyncedAccounts/cleanupDesyncedAccounts.processor", () => ({ cleanupDesyncedAccountsProcessor: processors.desynced }));
vi.mock("../system/cleanupExpiredEventInvitations/cleanupExpiredEventInvitations.processor", () => ({ cleanupExpiredEventInvitationsProcessor: processors.invitations }));
vi.mock("../system/sampleSystemHealth/sampleSystemHealth.processor", () => ({ sampleSystemHealthProcessor: processors.sampleHealth }));
vi.mock("../reports/checkReportSchedules/checkReportSchedules.processor", () => ({ checkReportSchedulesProcessor: processors.checkSchedules }));
vi.mock("../reports/cleanupEphemeralReports/cleanupEphemeralReports.processor", () => ({ cleanupEphemeralReportsProcessor: processors.ephemeral }));
vi.mock("../reports/cleanupExpiredReportRecords/cleanupExpiredReportRecords.processor", () => ({ cleanupExpiredReportRecordsProcessor: processors.reportRecords }));
vi.mock("../reports/purgeTrashedReports/purgeTrashedReports.processor", () => ({ purgeTrashedReportsProcessor: processors.purgeTrashed }));
vi.mock("../reports/cleanupExpiredShareLinks/cleanupExpiredShareLinks.processor", () => ({ cleanupExpiredShareLinksProcessor: processors.shareLinks }));

import { MAINTENANCE_TASKS, maintenanceProcessor } from "./maintenance.tasks";

const jobNamed = (name: string) => ({ name, id: "1" }) as Job;

describe("maintenanceProcessor", () => {
  it("despacha o job para o processor da tarefa de mesmo nome", async () => {
    const job = jobNamed("check-report-schedules");

    await expect(maintenanceProcessor(job)).resolves.toBe("ok");
    expect(processors.checkSchedules).toHaveBeenCalledWith(job);
    expect(processors.sampleHealth).not.toHaveBeenCalled();
  });

  it("job com nome desconhecido falha em vez de concluir sem fazer nada", async () => {
    await expect(maintenanceProcessor(jobNamed("tarefa-inexistente"))).rejects.toThrow("tarefa-inexistente");
  });

  it("cada uma das 12 tarefas tem nome único e um processor distinto", () => {
    expect(MAINTENANCE_TASKS).toHaveLength(12);
    expect(new Set(MAINTENANCE_TASKS.map((task) => task.name)).size).toBe(12);
    expect(new Set(MAINTENANCE_TASKS.map((task) => task.processor)).size).toBe(12);
  });
});
