import { cleanAllQueues } from "@utils/queues/cleanCompletedJobs";
import { sendAccountVerificationEmailWorker } from "./mail/accountVerification/accountVerification.mail.worker";
import { sendWelcomeUserEmailWorker } from "./mail/welcomeUser/welcomeUser.mail.worker";
import { sendResetPasswordEmailWorker } from "./mail/resetPassword/resetPassword.mail.worker";
import { notificationWorker } from "./notifications/notification.worker";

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
     // Limpeza inicial de filas
    //cleanAllQueues().catch(console.error);

    // Agendamento de limpeza periódica
    //workerCleaningPeriodically();

    // Inicialização dos Workers
    await sendAccountVerificationEmailWorker();
    await sendWelcomeUserEmailWorker();
    await sendResetPasswordEmailWorker();
    await notificationWorker();

    console.log("📬 (worker) Todos os workers de filas foram inicializados com sucesso!");
};
