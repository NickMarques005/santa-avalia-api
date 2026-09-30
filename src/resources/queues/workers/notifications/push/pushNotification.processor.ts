import { Job } from "bullmq";
import { sendPushToUser } from "@domains/pushDevices/services/pushSender.service";
import { PushNotificationJobData } from "./pushNotification.job";

export const pushNotificationProcessor = async (job: Job<PushNotificationJobData>) => {
  const { userId, payload } = job.data;

  const result = await sendPushToUser(userId, payload);

  // Sem dispositivos ativos = nada a fazer (não é erro).
  if (result.attempted === 0) return result;

  // Só faz retry quando NADA foi entregue e houve falha transitória do FCM.
  // Entrega parcial não relança: repetir mandaria push duplicado aos dispositivos
  // que já receberam (a `tag` colapsa o duplicado, mas evitamos a chance).
  if (result.sent === 0 && result.transientFailures > 0) {
    throw new Error(`Falha transitória no FCM (${result.transientFailures}/${result.attempted} dispositivos)`);
  }

  return result;
};
