import { Job } from "bullmq";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { bulkCreateEvaluationsForEvent, finalizeEventEvaluations } from "@domains/evaluations/services/evaluation.service";
import { archivePublishedEventFormsService } from "@domains/forms/services/form.services";
import { triggerOnEventCompleteSchedulesService } from "@domains/reports/services/reportSchedule.service";
import { EventEndJobData, EventStartJobData } from "./eventScheduleLifecycle.job";

/**
 * Cada branch é guarded pelo status esperado — se o evento foi despublicado
 * entre o agendamento e o disparo do job (que não deu tempo de ser
 * removido), a atualização vira no-op silencioso.
 */
export const eventScheduleLifecycleProcessor = async (job: Job) => {
  switch (job.name) {
    case "event-start": {
      const { eventId } = job.data as EventStartJobData;
      const updated = await AcademicEventModel.findOneAndUpdate(
        { _id: eventId, status: "upcoming" },
        { $set: { status: "in_progress" } },
      ).exec();

      // Bulk-create de Evaluation (Tarefa 4, 4.1) — só dispara se a transição
      // realmente aconteceu aqui (evita recriar em reentrância de job já
      // no-op). Índice único (formAssignmentId, evaluatorId, round) no
      // Evaluation ainda protege contra duplicata mesmo se isso mudar.
      if (updated) {
        await bulkCreateEvaluationsForEvent(eventId);
      }
      return;
    }

    case "event-end": {
      const { eventId } = job.data as EventEndJobData;

      // Guard prévio (não só o do findOneAndUpdate abaixo): sem isso,
      // finalizeEventEvaluations/archivePublishedEventFormsService rodariam
      // mesmo se o evento tiver sido cancelado/despublicado antes do job
      // disparar — cancelamento não é "encerramento com sucesso".
      const current = await AcademicEventModel.findById(eventId).select("status").lean().exec();
      if (!current || current.status !== "in_progress") return;

      // "Tarefa 6" / RDN Relatórios §16 — evaluations pendentes travadas em
      // `not_evaluated` e forms `event` publicados arquivados ANTES da
      // transição pra completed, nunca em paralelo: garante que qualquer
      // relatório gerado na hora do encerramento (on_event_complete, logo
      // abaixo) lê dado já num estado terminal. Ambas as operações são
      // idempotentes — reentrância do job vira no-op.
      await finalizeEventEvaluations(eventId);
      await archivePublishedEventFormsService(eventId, null);

      const updated = await AcademicEventModel.findOneAndUpdate(
        { _id: eventId, status: "in_progress" },
        { $set: { status: "completed" } },
      ).exec();

      // RDN Relatórios §9 — dispara DEPOIS da transição persistida, nunca em
      // paralelo, e só se ela realmente aconteceu aqui (evita reentrância).
      if (updated) {
        await triggerOnEventCompleteSchedulesService(eventId);
      }
      return;
    }

    default:
      throw new Error(`(eventScheduleLifecycleProcessor) job.name desconhecido: ${job.name}`);
  }
};
