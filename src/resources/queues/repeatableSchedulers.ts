import { Queue } from "bullmq";
import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import type { SchedulerOptions } from "@resources/queues/queueFactory";
import { scheduleCleanupOrphanTempImagesJob } from "./workers/system/cleanupOrphanTempImages/cleanupOrphanTempImages.job";
import { scheduleCleanupUnconfirmedAdminUsersJob } from "./workers/system/cleanupUnconfirmedAdminUsers/cleanupUnconfirmedAdminUsers.job";
import { scheduleAnonymizeDeletedUsersJob } from "./workers/system/anonymizeDeletedUsers/anonymizeDeletedUsers.job";
import { scheduleCleanupDesyncedAccountsJob } from "./workers/system/cleanupDesyncedAccounts/cleanupDesyncedAccounts.job";
import { scheduleCleanupExpiredEventInvitationsJob } from "./workers/system/cleanupExpiredEventInvitations/cleanupExpiredEventInvitations.job";
import { scheduleCleanupPendingDeletionAssetsJob } from "./workers/system/cleanupPendingDeletionAssets/cleanupPendingDeletionAssets.job";
import { scheduleCleanupEphemeralReportsJob } from "./workers/reports/cleanupEphemeralReports/cleanupEphemeralReports.job";
import { scheduleCleanupExpiredReportRecordsJob } from "./workers/reports/cleanupExpiredReportRecords/cleanupExpiredReportRecords.job";
import { schedulePurgeTrashedReportsJob } from "./workers/reports/purgeTrashedReports/purgeTrashedReports.job";
import { scheduleCleanupExpiredShareLinksJob } from "./workers/reports/cleanupExpiredShareLinks/cleanupExpiredShareLinks.job";
import { scheduleCheckReportSchedulesJob } from "./workers/reports/checkReportSchedules/checkReportSchedules.job";

/**
 * Os jobs REPETÍVEIS (limpezas e `check-report-schedules`) guardam o scheduler no Redis e cada um é criado uma
 * vez, no boot, pelo respectivo worker. Se o Redis zerar com a API no ar, os schedulers somem e nada os recria até
 * o próximo boot. Este watchdog os reafirma periodicamente: `upsertJobScheduler` é idempotente (o id do job
 * carrega o horário, então repetir a chamada não duplica nenhuma execução).
 *
 * `check-report-schedules` fica AQUI (BullMQ) e não no loop em processo de propósito: o BullMQ garante um único
 * tick no cluster, e rodá-lo em cada instância duplicaria relatórios agendados.
 */
const REPEATABLE_SCHEDULERS: { name: string; ensure: (opts?: SchedulerOptions) => Promise<void> }[] = [
  { name: "cleanup-orphan-temp-images", ensure: scheduleCleanupOrphanTempImagesJob },
  { name: "cleanup-unconfirmed-admin-users", ensure: scheduleCleanupUnconfirmedAdminUsersJob },
  { name: "anonymize-deleted-users", ensure: scheduleAnonymizeDeletedUsersJob },
  { name: "cleanup-desynced-accounts", ensure: scheduleCleanupDesyncedAccountsJob },
  { name: "cleanup-expired-event-invitations", ensure: scheduleCleanupExpiredEventInvitationsJob },
  { name: "cleanup-pending-deletion-assets", ensure: scheduleCleanupPendingDeletionAssetsJob },
  { name: "cleanup-ephemeral-reports", ensure: scheduleCleanupEphemeralReportsJob },
  { name: "cleanup-expired-report-records", ensure: scheduleCleanupExpiredReportRecordsJob },
  { name: "purge-trashed-reports", ensure: schedulePurgeTrashedReportsJob },
  { name: "cleanup-expired-share-links", ensure: scheduleCleanupExpiredShareLinksJob },
  { name: "check-report-schedules", ensure: scheduleCheckReportSchedulesJob },
];

/** Reafirma todos os schedulers repetíveis. Falha de um não impede os outros. Devolve quantos foram reafirmados. */
export const ensureRepeatableSchedulers = async (opts: SchedulerOptions = {}): Promise<number> => {
  let ensured = 0;
  for (const scheduler of REPEATABLE_SCHEDULERS) {
    try {
      await scheduler.ensure(opts);
      ensured++;
    } catch (err) {
      console.error(`❌ (schedulers) Falha ao reafirmar "${scheduler.name}":`, err);
    }
  }
  return ensured;
};

const LEGACY_RECONCILER_QUEUE = "event-lifecycle-reconciler";
const LEGACY_RECONCILER_SCHEDULER = "event-lifecycle-reconcile";

/**
 * O reconciliador do ciclo de vida chegou a ser um job repetível do BullMQ (Fase 2) e hoje roda no loop em processo.
 * Num Redis que já tenha o scheduler antigo, ele continuaria enfileirando ticks que ninguém consome (vazamento).
 * Remove a fila legada se existir — idempotente e sem efeito (nem escrita) quando ela não existe.
 */
export const removeLegacyEventLifecycleReconciler = async (): Promise<boolean> => {
  const connection = getBullMQRedisConnection();
  if (!(await connection.exists(`bull:${LEGACY_RECONCILER_QUEUE}:meta`))) return false;

  const queue = new Queue(LEGACY_RECONCILER_QUEUE, { connection });
  try {
    await queue.removeJobScheduler(LEGACY_RECONCILER_SCHEDULER);
    await queue.obliterate({ force: true });
  } finally {
    await queue.close();
  }
  console.log("🧹 (bullmq) Fila legada do reconciliador do ciclo de vida removida (agora roda no loop de manutenção).");
  return true;
};
