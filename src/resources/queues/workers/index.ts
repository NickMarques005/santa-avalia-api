import { cleanAllQueues } from "@utils/queues/cleanCompletedJobs";
import { sendTransactionalEmailWorker } from "./mail/transactionalEmail/transactionalEmail.worker";
import { notificationWorker } from "./notifications/notification.worker";
import { pushNotificationWorker } from "./notifications/push/pushNotification.worker";
import { cleanupOrphanTempImagesWorker } from "./system/cleanupOrphanTempImages/cleanupOrphanTempImages.worker";
import { cleanupPendingDeletionAssetsWorker } from "./system/cleanupPendingDeletionAssets/cleanupPendingDeletionAssets.worker";
import { cleanupUnconfirmedAdminUsersWorker } from "./system/cleanupUnconfirmedAdminUsers/cleanupUnconfirmedAdminUsers.worker";
import { anonymizeDeletedUsersWorker } from "./system/anonymizeDeletedUsers/anonymizeDeletedUsers.worker";
import { cleanupDesyncedAccountsWorker } from "./system/cleanupDesyncedAccounts/cleanupDesyncedAccounts.worker";
import { cleanupExpiredEventInvitationsWorker } from "./system/cleanupExpiredEventInvitations/cleanupExpiredEventInvitations.worker";
import { eventScheduleLifecycleWorker } from "./system/eventScheduleLifecycle/eventScheduleLifecycle.worker";
import { startBackgroundMaintenance } from "@resources/maintenance/backgroundMaintenance";
import { ENV } from "@config/environment";
import { taskDueReminderWorker } from "./system/taskDueReminder/taskDueReminder.worker";
import { generateReportWorker } from "./reports/generateReport/generateReport.worker";
import { checkReportSchedulesWorker } from "./reports/checkReportSchedules/checkReportSchedules.worker";
import { cleanupEphemeralReportsWorker } from "./reports/cleanupEphemeralReports/cleanupEphemeralReports.worker";
import { cleanupExpiredReportRecordsWorker } from "./reports/cleanupExpiredReportRecords/cleanupExpiredReportRecords.worker";
import { purgeTrashedReportsWorker } from "./reports/purgeTrashedReports/purgeTrashedReports.worker";
import { cleanupExpiredShareLinksWorker } from "./reports/cleanupExpiredShareLinks/cleanupExpiredShareLinks.worker";

const workerCleaningPeriodically = () => {
    let isCleaning = false;

    setInterval(async () => {
        if (isCleaning) return;

        try {
            isCleaning = true;
            await cleanAllQueues();
        } catch (err) {
            console.error("❌ Erro ao limpar filas:", err);
        } finally {
            isCleaning = false;
        }
    }, 10 * 60 * 1000); // a cada 10 minutos
};

export const initializeWorkers = async () => {
    if (!ENV.WORKERS_ENABLED) {
        console.log("⏸️  (worker) WORKERS_ENABLED=false — este processo não sobe workers BullMQ (apenas enfileira).");
        return;
    }

     // Limpeza inicial de filas
    //cleanAllQueues().catch(console.error);

    // Agendamento de limpeza periódica
    //workerCleaningPeriodically();

    // Inicialização dos Workers
    await sendTransactionalEmailWorker();
    await notificationWorker();
    await pushNotificationWorker();
    await cleanupOrphanTempImagesWorker();
    await cleanupPendingDeletionAssetsWorker();
    await cleanupUnconfirmedAdminUsersWorker();
    await anonymizeDeletedUsersWorker();
    await cleanupDesyncedAccountsWorker();
    await cleanupExpiredEventInvitationsWorker();
    await eventScheduleLifecycleWorker();
    await taskDueReminderWorker();
    await generateReportWorker();
    await checkReportSchedulesWorker();
    await cleanupEphemeralReportsWorker();
    await cleanupExpiredReportRecordsWorker();
    await purgeTrashedReportsWorker();
    await cleanupExpiredShareLinksWorker();

    await startBackgroundMaintenance();

    console.log("📬 (worker) Todos os workers de filas foram inicializados com sucesso!");
};
