import { sendTransactionalEmailWorker } from "./mail/transactionalEmail/transactionalEmail.worker";
import { notificationWorker } from "./notifications/notification.worker";
import { pushNotificationWorker } from "./notifications/push/pushNotification.worker";
import { eventScheduleLifecycleWorker } from "./system/eventScheduleLifecycle/eventScheduleLifecycle.worker";
import { taskDueReminderWorker } from "./system/taskDueReminder/taskDueReminder.worker";
import { generateReportWorker } from "./reports/generateReport/generateReport.worker";
import { maintenanceWorker } from "./maintenance/maintenance.worker";
import { startBackgroundMaintenance } from "@resources/maintenance/backgroundMaintenance";
import { ENV } from "@config/environment";

export const initializeWorkers = async () => {
    if (!ENV.WORKERS_ENABLED) {
        console.log("⏸️  (worker) WORKERS_ENABLED=false — este processo não sobe workers BullMQ (apenas enfileira).");
        return;
    }

    await sendTransactionalEmailWorker();
    await notificationWorker();
    await pushNotificationWorker();
    await eventScheduleLifecycleWorker();
    await taskDueReminderWorker();
    await generateReportWorker();
    await maintenanceWorker();

    await startBackgroundMaintenance();

    console.log("📬 (worker) Todos os workers de filas foram inicializados com sucesso!");
};
