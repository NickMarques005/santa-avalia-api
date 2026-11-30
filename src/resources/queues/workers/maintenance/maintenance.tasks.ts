import type { Job } from "bullmq";
import { InternalServerError } from "@utils/errors";
import { cleanupOrphanTempImagesProcessor } from "../system/cleanupOrphanTempImages/cleanupOrphanTempImages.processor";
import { cleanupPendingDeletionAssetsProcessor } from "../system/cleanupPendingDeletionAssets/cleanupPendingDeletionAssets.processor";
import { cleanupUnconfirmedAdminUsersProcessor } from "../system/cleanupUnconfirmedAdminUsers/cleanupUnconfirmedAdminUsers.processor";
import { anonymizeDeletedUsersProcessor } from "../system/anonymizeDeletedUsers/anonymizeDeletedUsers.processor";
import { cleanupDesyncedAccountsProcessor } from "../system/cleanupDesyncedAccounts/cleanupDesyncedAccounts.processor";
import { cleanupExpiredEventInvitationsProcessor } from "../system/cleanupExpiredEventInvitations/cleanupExpiredEventInvitations.processor";
import { sampleSystemHealthProcessor } from "../system/sampleSystemHealth/sampleSystemHealth.processor";
import { cleanupEphemeralReportsProcessor } from "../reports/cleanupEphemeralReports/cleanupEphemeralReports.processor";
import { cleanupExpiredReportRecordsProcessor } from "../reports/cleanupExpiredReportRecords/cleanupExpiredReportRecords.processor";
import { purgeTrashedReportsProcessor } from "../reports/purgeTrashedReports/purgeTrashedReports.processor";
import { cleanupExpiredShareLinksProcessor } from "../reports/cleanupExpiredShareLinks/cleanupExpiredShareLinks.processor";
import { purgeTrashedFormsProcessor } from "../forms/purgeTrashedForms/purgeTrashedForms.processor";

/**
 * Tarefas periódicas de manutenção compartilham uma única fila: cada Worker do BullMQ prende uma conexão bloqueante
 * do Redis, e tarefas que rodam de minuto em minuto até uma vez por dia não justificam uma conexão cada.
 * Continuam no BullMQ (e não no loop em processo) porque o scheduler garante uma única execução por horário no
 * cluster — uma limpeza rodando em cada instância faria o mesmo trabalho N vezes.
 */
export const MAINTENANCE_QUEUE_NAME = "maintenance";

/** Tarefas que saíram: o scheduler delas ainda pode estar no Redis e é removido ao reafirmar os demais. */
export const RETIRED_MAINTENANCE_TASKS = ["check-report-schedules"] as const;

export interface MaintenanceTaskDefinition {
  /** Id do scheduler e nome do job — o worker despacha por ele. */
  name: string;
  /** Cron em UTC. */
  pattern: string;
  processor: (job: Job) => Promise<unknown>;
}

export const MAINTENANCE_TASKS: readonly MaintenanceTaskDefinition[] = [
  { name: "sample-system-health", pattern: "* * * * *", processor: sampleSystemHealthProcessor },
  { name: "cleanup-expired-event-invitations", pattern: "0 * * * *", processor: cleanupExpiredEventInvitationsProcessor },
  // De hora em hora: vídeos têm janela de graça de 1h; imagens seguem em 7 dias (ver processor).
  { name: "cleanup-pending-deletion-assets", pattern: "0 * * * *", processor: cleanupPendingDeletionAssetsProcessor },
  { name: "cleanup-ephemeral-reports", pattern: "0 * * * *", processor: cleanupEphemeralReportsProcessor },
  { name: "cleanup-orphan-temp-images", pattern: "0 3 * * *", processor: cleanupOrphanTempImagesProcessor },
  { name: "cleanup-unconfirmed-admin-users", pattern: "0 4 * * *", processor: cleanupUnconfirmedAdminUsersProcessor },
  { name: "cleanup-expired-report-records", pattern: "0 4 * * *", processor: cleanupExpiredReportRecordsProcessor },
  { name: "anonymize-deleted-users", pattern: "30 4 * * *", processor: anonymizeDeletedUsersProcessor },
  { name: "cleanup-expired-share-links", pattern: "30 4 * * *", processor: cleanupExpiredShareLinksProcessor },
  { name: "cleanup-desynced-accounts", pattern: "0 5 * * *", processor: cleanupDesyncedAccountsProcessor },
  { name: "purge-trashed-reports", pattern: "0 5 * * *", processor: purgeTrashedReportsProcessor },
  { name: "purge-trashed-forms", pattern: "0 5 * * *", processor: purgeTrashedFormsProcessor },
];

const processorsByName = new Map(MAINTENANCE_TASKS.map((task) => [task.name, task.processor]));

/** Job com nome desconhecido falha (e aparece nos Logs) em vez de ser concluído sem fazer nada. */
export const maintenanceProcessor = async (job: Job): Promise<unknown> => {
  const processor = processorsByName.get(job.name);
  if (!processor) throw new InternalServerError(`Tarefa de manutenção desconhecida: "${job.name}"`);
  return processor(job);
};
