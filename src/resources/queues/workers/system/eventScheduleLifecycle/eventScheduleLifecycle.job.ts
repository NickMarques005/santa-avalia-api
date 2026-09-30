import { getBullMQRedisConnection } from "@resources/database/redis/redis.connection";
import { JobsOptions, Queue } from "bullmq";
import { Types } from "mongoose";
import { AcademicEventModel } from "@domains/events/models/event.model";
import {
  LIFECYCLE_JOB_KINDS,
  LifecycleEventSnapshot,
  LifecycleJobKind,
  PlannedLifecycleJob,
  SCHEDULE_CLOCK_TOLERANCE_MS,
  lifecycleJobId,
  planLifecycleJobs,
  toDate,
} from "@domains/events/helpers/eventLifecyclePlan.helper";

export const EVENT_SCHEDULE_LIFECYCLE_QUEUE_NAME = "event-schedule-lifecycle";

/**
 * Payload de todos os jobs do ciclo de vida. `scheduledFor` (ISO) é o horário de negócio que motivou o job:
 * o processador compara com o horário ATUAL do evento e vira no-op se mudou (ex.: prorrogação). Jobs criados
 * antes da Fase 2 não têm o campo e são tratados só pelo relógio + guardas de status.
 */
export type EventLifecycleJobData = { eventId: string; scheduledFor?: string };
export type EventStartJobData = EventLifecycleJobData;
export type EventEndJobData = EventLifecycleJobData;

let queue: Queue | null = null;

/**
 * Fila dos jobs delayed do ciclo de vida do evento (start, end, lembretes 24h/1h, "falta pouco"). O Mongo é a
 * fonte da verdade: estes jobs só dão precisão ao segundo; se o Redis perder algum, o reconciliador
 * (`eventLifecycleReconciler`) executa o que venceu e recria o que falta.
 */
export const getEventScheduleLifecycleQueue = async () => {
  if (!queue) {
    const connection = await getBullMQRedisConnection();
    queue = new Queue(EVENT_SCHEDULE_LIFECYCLE_QUEUE_NAME, { connection });
  }
  return queue;
};

const DAY_S = 24 * 60 * 60;

/**
 * Start/end são críticos (5 tentativas, backoff exponencial 5 s → ~75 s no total); lembretes são
 * descartáveis (3 tentativas). Concluídos/falhos ficam retidos um tempo para diagnóstico — por isso o
 * `syncEventLifecycleJobs` SEMPRE remove o jobId antes de adicionar (BullMQ ignora `add` de id existente).
 */
const jobOptions = (kind: LifecycleJobKind, jobId: string, runAt: Date, now: Date): JobsOptions => {
  const critical = kind === "event-start" || kind === "event-end";
  return {
    jobId,
    delay: Math.max(0, runAt.getTime() - now.getTime()),
    attempts: critical ? 5 : 3,
    backoff: { type: "exponential", delay: critical ? 5_000 : 3_000 },
    removeOnComplete: { age: DAY_S, count: 1000 },
    removeOnFail: { age: 7 * DAY_S, count: 1000 },
  };
};

const allJobIds = (eventId: string) => LIFECYCLE_JOB_KINDS.map((kind) => lifecycleJobId(kind, eventId));

/**
 * Remove todos os jobs do evento. Um job em execução no momento (locked) não pode ser removido — o BullMQ
 * lança nesse caso; é seguro ignorar porque o processador reconfere o Mongo antes de agir (job "velho" vira
 * no-op). Qualquer outra falha é propagada.
 */
export const cancelEventLifecycleJobs = async (eventId: string) => {
  const q = await getEventScheduleLifecycleQueue();
  await Promise.all(
    allJobIds(eventId).map(async (jobId) => {
      try {
        await q.remove(jobId);
      } catch (err) {
        const job = await q.getJob(jobId);
        const isActive = job ? await job.isActive() : false;
        if (!isActive) throw err;
      }
    }),
  );
};

export type LifecycleSyncInput = LifecycleEventSnapshot & { _id?: unknown; id?: unknown };

const SNAPSHOT_FIELDS =
  "status isPublished isArchived isDeleted effectiveStartAt effectiveEndAt extendedEndAt actualStartAt actualEndAt lifecycle";

/** Carrega do Mongo o que o plano precisa (o documento em mãos do caller pode estar desatualizado). */
const loadSnapshot = async (eventId: string): Promise<LifecycleEventSnapshot | null> => {
  if (!Types.ObjectId.isValid(eventId)) return null;
  return AcademicEventModel.findById(eventId).select(SNAPSHOT_FIELDS).lean<LifecycleEventSnapshot>().exec();
};

const resolveInput = async (
  input: string | LifecycleSyncInput,
): Promise<{ eventId: string; snapshot: LifecycleEventSnapshot | null }> => {
  if (typeof input === "string") return { eventId: input, snapshot: await loadSnapshot(input) };
  const rawId = input._id ?? input.id;
  if (!rawId) throw new Error("(syncEventLifecycleJobs) evento sem id.");
  return { eventId: String(rawId), snapshot: input };
};

/**
 * Sincroniza os jobs do evento com o que o Mongo diz AGORA: remove todos e recria exatamente o plano
 * (`planLifecycleJobs`) — idempotente, chamado em publish, extend, unarchive e pelo reconciliador. Um evento
 * que não é mais agendável (despublicado, arquivado, encerrado…) fica sem nenhum job.
 *
 * O `event-end` é criado PRIMEIRO e conferido (quando ainda no futuro): é o que garante que um evento
 * publicado termina. Lança se o agendamento não puder ser confirmado — quem publica desfaz a publicação.
 */
export const syncEventLifecycleJobs = async (
  input: string | LifecycleSyncInput,
  now: Date = new Date(),
): Promise<PlannedLifecycleJob[]> => {
  const { eventId, snapshot } = await resolveInput(input);
  await cancelEventLifecycleJobs(eventId);
  if (!snapshot) return [];

  const plan = planLifecycleJobs(eventId, snapshot, now);
  if (plan.length === 0) return plan;

  const q = await getEventScheduleLifecycleQueue();
  for (const planned of plan) {
    const data: EventLifecycleJobData = { eventId, scheduledFor: planned.scheduledFor.toISOString() };
    await q.add(planned.kind, data, jobOptions(planned.kind, planned.jobId, planned.runAt, now));

    if (planned.kind === "event-end" && planned.runAt.getTime() > now.getTime()) {
      const confirmed = await q.getJob(planned.jobId);
      if (!confirmed) throw new Error(`Job ${planned.jobId} não foi criado.`);
    }
  }

  await AcademicEventModel.updateOne({ _id: eventId }, { $set: { "lifecycle.jobsSyncedAt": new Date() } }).exec();
  return plan;
};

/**
 * Jobs do plano que não existem no Redis OU existem com um horário diferente do atual (prorrogação cujo
 * reagendamento falhou). Usado pelo reconciliador para decidir se vale ressincronizar o evento.
 */
export const findMissingLifecycleJobs = async (
  eventId: string,
  snapshot: LifecycleEventSnapshot,
  now: Date = new Date(),
): Promise<PlannedLifecycleJob[]> => {
  const plan = planLifecycleJobs(eventId, snapshot, now);
  if (plan.length === 0) return [];
  const q = await getEventScheduleLifecycleQueue();
  const jobs = await Promise.all(plan.map((planned) => q.getJob(planned.jobId)));
  return plan.filter((planned, index) => {
    const existing = jobs[index];
    if (!existing) return true;
    const scheduledFor = toDate((existing.data as EventLifecycleJobData | undefined)?.scheduledFor);
    if (!scheduledFor) return true; // job legado (pré-Fase 2): recriar com o payload novo
    return Math.abs(scheduledFor.getTime() - planned.scheduledFor.getTime()) > SCHEDULE_CLOCK_TOLERANCE_MS;
  });
};
