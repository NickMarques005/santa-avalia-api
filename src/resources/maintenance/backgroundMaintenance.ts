import { ENV } from "@config/environment";
import { getRedisDatabase } from "@resources/database/redis/redis.connection";
import { getSocketIO } from "@resources/socket";
import { runEventPresenceHeartbeat } from "@resources/socket/handlers/event.handler";
import { cleanAllQueues } from "@utils/queues/cleanCompletedJobs";
import { ensureRepeatableSchedulers, removeLegacyEventLifecycleReconciler } from "@resources/queues/repeatableSchedulers";
import { runEventLifecycleReconciler } from "@domains/events/services/eventLifecycleReconciler.service";
import { runSessionActivitySweep } from "@domains/events/services/eventSessionActivity.service";
import { runTaskReminderSweep } from "@domains/tasks/services/taskReminder.service";
import { runStuckReportSweep } from "@domains/reports/services/reportRecovery.service";
import { runEvaluationNotificationSweeps } from "@domains/evaluations/services/evaluationReminders.service";
import { runProjectResultsSweep } from "@domains/evaluations/services/consolidation.service";
import { registerMaintenanceTask, startMaintenanceLoop } from "./maintenanceLoop";
import { createRedisHealthMonitor } from "./redisHealth";

const SECOND_MS = 1_000;
const MINUTE_MS = 60_000;

/**
 * Loop de manutenção DENTRO da API (ver `maintenanceLoop.ts`). Tudo aqui consulta o Mongo (a fonte da verdade) e é
 * idempotente, então o sistema sobrevive a um Redis que zere com a API no ar — os jobs delayed do BullMQ (início/fim
 * de evento, lembretes de tarefa…) viram só um "acelerador" de precisão:
 *
 *  - `event-presence`    30 s: batimento da presença dos eventos (reafirma os sockets desta instância no Redis);
 *  - `event-lifecycle`   1 min (+boot): executa início/fim vencidos, retoma efeitos pela metade e recria jobs ausentes;
 *  - `session-activity`  1 min: registra "sessão começou/foi concluída" no feed do evento em andamento;
 *  - `task-reminders`    1 min: lembretes de prazo vencidos que ficaram sem aviso;
 *  - `evaluation-notices` 1 min: avisos ao avaliador — "a sessão abriu" (#15) e lembrete diário de pendências (#16);
 *  - `project-results`  15 s: recalcula a consolidação dos projetos cuja nota ficou defasada (envio/descarte/reabertura);
 *  - `stuck-reports`     2 min: relatórios presos em `requested`/`generating` (job perdido / worker morto);
 *  - `ensure-schedulers` 10 min: reafirma os schedulers repetíveis (limpezas, `check-report-schedules`) que vivem no Redis;
 *  - `queue-clean`       6 h (+boot): apaga jobs concluídos/falhos antigos de TODAS as filas (memória do Redis);
 *  - `redis-health`      5 min (+boot): política de memória, uso e persistência — avisa em vez de descobrir no OOM.
 */
export const MAINTENANCE_SCHEDULE = {
  eventPresence: { name: "event-presence", everyMs: 30 * SECOND_MS, runOnBoot: false },
  eventLifecycle: { name: "event-lifecycle", everyMs: MINUTE_MS, runOnBoot: true },
  sessionActivity: { name: "session-activity", everyMs: MINUTE_MS, runOnBoot: false },
  taskReminders: { name: "task-reminders", everyMs: MINUTE_MS, runOnBoot: false },
  evaluationNotices: { name: "evaluation-notices", everyMs: MINUTE_MS, runOnBoot: false },
  projectResults: { name: "project-results", everyMs: 15 * SECOND_MS, runOnBoot: false },
  stuckReports: { name: "stuck-reports", everyMs: 2 * MINUTE_MS, runOnBoot: false },
  ensureSchedulers: { name: "ensure-schedulers", everyMs: 10 * MINUTE_MS, runOnBoot: false },
  queueClean: { name: "queue-clean", everyMs: 6 * 60 * MINUTE_MS, runOnBoot: true },
  redisHealth: { name: "redis-health", everyMs: 5 * MINUTE_MS, runOnBoot: true },
} as const;

export const startBackgroundMaintenance = async (): Promise<void> => {
  // Um Redis que ainda tenha o scheduler legado do reconciliador (Fase 2 o rodou no BullMQ) continuaria enfileirando
  // ticks que ninguém consome. Falha aqui nunca pode impedir o loop de subir.
  await removeLegacyEventLifecycleReconciler().catch((err) => {
    console.error("❌ (maintenance) Falha ao remover a fila legada do reconciliador:", err);
  });

  const S = MAINTENANCE_SCHEDULE;
  registerMaintenanceTask({ ...S.eventPresence, run: () => runEventPresenceHeartbeat(getSocketIO()) });
  registerMaintenanceTask({ ...S.eventLifecycle, run: runEventLifecycleReconciler });
  registerMaintenanceTask({ ...S.sessionActivity, run: runSessionActivitySweep });
  registerMaintenanceTask({ ...S.taskReminders, run: runTaskReminderSweep });
  registerMaintenanceTask({ ...S.evaluationNotices, run: runEvaluationNotificationSweeps });
  registerMaintenanceTask({ ...S.projectResults, run: () => runProjectResultsSweep() });
  registerMaintenanceTask({ ...S.stuckReports, run: runStuckReportSweep });
  registerMaintenanceTask({ ...S.ensureSchedulers, run: () => ensureRepeatableSchedulers({ quiet: true }) });
  registerMaintenanceTask({ ...S.queueClean, run: cleanAllQueues });
  registerMaintenanceTask({
    ...S.redisHealth,
    run: createRedisHealthMonitor({ client: getRedisDatabase(), maxMemoryMb: ENV.REDIS_MAX_MEMORY_MB }),
  });

  startMaintenanceLoop();
  console.log("🔁 (maintenance) Loop de manutenção iniciado (ciclo de vida, tarefas, relatórios, schedulers, limpeza de filas, saúde do Redis).");
};
