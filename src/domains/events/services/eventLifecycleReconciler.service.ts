import { Types } from "mongoose";
import * as eventLifecycleRepo from "@domains/events/repositories/eventLifecycle.repository";
import { EventTransitionService } from "@domains/events/services/eventTransition.service";
import {
    LifecycleEventSnapshot,
    SWEEPER_GRACE_MS,
    canSweeperRetry,
    detectDueTransition,
    hasPendingEndEffects,
    hasPendingStartEffects,
} from "@domains/events/helpers/eventLifecyclePlan.helper";
import {
    findMissingLifecycleJobs,
    syncEventLifecycleJobs,
} from "@resources/queues/workers/system/eventScheduleLifecycle/eventScheduleLifecycle.job";

/** Eventos que começam dentro deste horizonte têm os jobs conferidos a cada tick (os mais distantes só quando se aproximam). */
const JOB_HEALING_HORIZON_MS = 48 * 60 * 60 * 1000;

export interface ReconcileReport {
    started: number;
    completed: number;
    effectsResumed: number;
    jobsHealed: number;
    failed: number;
}

type LeanEvent = LifecycleEventSnapshot & { _id: Types.ObjectId };

/**
 * Reconciliador do ciclo de vida (plano D2): o Mongo é a fonte da verdade e os jobs delayed são só o
 * "acelerador". Roda num loop DENTRO da API (`maintenanceLoop`, a cada minuto e no boot) e NÃO como job do
 * BullMQ — se o Redis zerar com a API no ar, um scheduler guardado nele sumiria junto e nada mais se curaria:
 *  1. executa transições VENCIDAS (início/fim que o job não cumpriu: Redis perdeu o job, API fora do ar…);
 *  2. retoma efeitos que ficaram pela metade (transição feita, avaliações/avisos não);
 *  3. recria jobs ausentes ou desatualizados dos eventos próximos.
 * Usa o MESMO `EventTransitionService` do job e dos endpoints manuais; as transições são atômicas, então
 * rodar junto com o job preciso ou em duas instâncias é seguro.
 */
export const reconcileEventLifecycle = async (now: Date = new Date()): Promise<ReconcileReport> => {
    const report: ReconcileReport = { started: 0, completed: 0, effectsResumed: 0, jobsHealed: 0, failed: 0 };
    const cutoff = new Date(now.getTime() - SWEEPER_GRACE_MS);
    const handled = new Set<string>();

    const guarded = async (eventId: string, kind: "start" | "complete", run: () => Promise<void>) => {
        try {
            await run();
        } catch (err) {
            report.failed++;
            console.error(`❌ (event-lifecycle-reconciler) Falha ao ${kind === "start" ? "iniciar" : "encerrar"} o evento ${eventId}:`, err);
            await EventTransitionService.recordTransitionFailure(eventId, kind, err).catch((recordErr) => {
                console.error("❌ (event-lifecycle-reconciler) Falha ao registrar a falha da transição:", recordErr);
            });
        }
    };

    // 1) Transições vencidas. Fim primeiro: um evento que já passou do fim não pode "só iniciar".
    const [endedInProgress, startedUpcoming] = await Promise.all([
        eventLifecycleRepo.findInProgressEndedBefore(cutoff),
        eventLifecycleRepo.findUpcomingStartedBefore(cutoff),
    ]);
    for (const event of [...endedInProgress, ...startedUpcoming] as unknown as LeanEvent[]) {
        const eventId = String(event._id);
        if (handled.has(eventId)) continue;
        const due = detectDueTransition(event, now, SWEEPER_GRACE_MS);
        if (!due || !canSweeperRetry(event, now)) continue;
        handled.add(eventId);

        if (due === "start") {
            await guarded(eventId, "start", async () => {
                const result = await EventTransitionService.startEvent(eventId, { reason: "sweeper" });
                if (result.transitioned) report.started++;
            });
        } else {
            await guarded(eventId, "complete", async () => {
                const result = await EventTransitionService.completeEvent(eventId, { reason: "sweeper" });
                if (result.transitioned) report.completed++;
            });
        }
    }

    // 2) Efeitos pendentes (marcador ausente): o serviço só refaz o que falta.
    const [startPending, endPending] = await Promise.all([
        eventLifecycleRepo.findInProgressWithoutStartEffects(),
        eventLifecycleRepo.findCompletedWithoutEndEffects(),
    ]);
    for (const event of startPending as unknown as LeanEvent[]) {
        const eventId = String(event._id);
        if (handled.has(eventId) || !hasPendingStartEffects(event, now) || !canSweeperRetry(event, now)) continue;
        handled.add(eventId);
        await guarded(eventId, "start", async () => {
            await EventTransitionService.startEvent(eventId, { reason: "sweeper" });
            report.effectsResumed++;
        });
    }
    for (const event of endPending as unknown as LeanEvent[]) {
        const eventId = String(event._id);
        if (handled.has(eventId) || !hasPendingEndEffects(event, now) || !canSweeperRetry(event, now)) continue;
        handled.add(eventId);
        await guarded(eventId, "complete", async () => {
            await EventTransitionService.completeEvent(eventId, { reason: "sweeper" });
            report.effectsResumed++;
        });
    }

    // 3) Cura de jobs: só recria o que falta/está desatualizado (1 `getJob` por job planejado, poucos eventos).
    const horizon = new Date(now.getTime() + JOB_HEALING_HORIZON_MS);
    const candidates = (await eventLifecycleRepo.findEventsForJobHealing(horizon)) as unknown as LeanEvent[];
    for (const event of candidates) {
        const eventId = String(event._id);
        try {
            const missing = await findMissingLifecycleJobs(eventId, event, now);
            if (missing.length === 0) continue;
            await syncEventLifecycleJobs(event, now);
            report.jobsHealed++;
            console.log(`🩹 (event-lifecycle-reconciler) Jobs recriados para o evento ${eventId}: ${missing.map((m) => m.kind).join(", ")}`);
        } catch (err) {
            console.error(`❌ (event-lifecycle-reconciler) Falha ao conferir/recriar jobs do evento ${eventId}:`, err);
        }
    }

    return report;
};

/** Passada do loop de manutenção: reconcilia e só loga quando fez alguma coisa. */
export const runEventLifecycleReconciler = async (): Promise<ReconcileReport> => {
    const report = await reconcileEventLifecycle();
    const acted = report.started + report.completed + report.effectsResumed + report.jobsHealed + report.failed;
    if (acted > 0) console.log("🔄 (event-lifecycle-reconciler)", report);
    return report;
};
