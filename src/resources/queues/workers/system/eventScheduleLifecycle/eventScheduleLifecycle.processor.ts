import { Job } from "bullmq";
import { EventTransitionService } from "@domains/events/services/eventTransition.service";
import type { EventLifecycleJobData } from "./eventScheduleLifecycle.job";

/**
 * Despacha os jobs do ciclo de vida para o `EventTransitionService` — o MESMO caminho usado pelo
 * reconciliador e pelos endpoints manuais. Este arquivo não decide nada: o serviço relê o Mongo, confere o
 * horário (`scheduledFor`) e o status, e vira no-op se o job está velho (evento prorrogado, despublicado,
 * arquivado, já iniciado/encerrado…). Qualquer exceção propaga para o BullMQ repetir (`attempts`/backoff).
 */
export const eventScheduleLifecycleProcessor = async (job: Job<EventLifecycleJobData>) => {
  const { eventId, scheduledFor } = job.data;

  switch (job.name) {
    case "event-start":
      await EventTransitionService.startEvent(eventId, { reason: "schedule", scheduledFor });
      return;

    case "event-end":
      await EventTransitionService.completeEvent(eventId, { reason: "schedule", scheduledFor });
      return;

    case "event-reminder-24h":
      await EventTransitionService.sendEventReminder(eventId, "24h", scheduledFor);
      return;

    case "event-reminder-1h":
      await EventTransitionService.sendEventReminder(eventId, "1h", scheduledFor);
      return;

    case "event-ending-soon":
      await EventTransitionService.sendEndingSoonAlert(eventId, scheduledFor);
      return;

    default:
      throw new Error(`(eventScheduleLifecycleProcessor) job.name desconhecido: ${job.name}`);
  }
};
