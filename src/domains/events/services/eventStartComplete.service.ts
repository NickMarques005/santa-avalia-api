import { ConflictError, NotFoundError } from "@utils/errors";
import { bulkCreateEvaluationsForEvent } from "@domains/evaluations/services/evaluation.service";
import { freezeEventResults } from "@domains/evaluations/services/consolidation.service";
import { isEventFinished } from "@app-types/features/event/event.structure.types";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import { SCHEDULE_CLOCK_TOLERANCE_MS, describeLifecycleActions, getScheduledEndAt, getScheduledStartAt, isJobStale } from "../helpers/eventLifecyclePlan.helper";
import { EventLifecycleNotifications } from "./eventLifecycleNotifications.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { COMPLETE_PRE_STEPS, EVENT_HAS_PENDING_EVALUATIONS_CODE, TransitionOptions, TransitionResult, emitSocket, isLive, loadMappedEvent, mapEvent, recordLifecycleActivity, resolveActor, runEndEffects, safely } from "./eventTransition.shared";

// ─── Início ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Efeitos de início: (1) cria as avaliações — idempotente; se falhar, o marcador continua vazio e o retry/
 * reconciliador repetem; (2) reivindica o marcador — só o vencedor faz (3) activity + socket + avisos #9.
 */
const runStartEffects = async (eventId: string, opts: TransitionOptions) => {
  await bulkCreateEvaluationsForEvent(eventId);

  const claimed = await eventLifecycleRepo.claimStartEffects(eventId, new Date());
  if (!claimed) return;

  const event = mapEvent(claimed);
  const manual = opts.reason === "manual";
  const { actor, notifyActor, excludeUserId } = await resolveActor(manual ? opts.actorUid : null);

  await safely("activity de início", () =>
    recordLifecycleActivity(
      event,
      "event-started",
      manual && actor
        ? `${bold(actor.name)} iniciou o evento ${bold(event.name)} antes do horário previsto.`
        : `O evento ${bold(event.name)} começou.`,
      actor,
    ),
  );
  await safely("socket de início", () => emitSocket(event, "started", actor));
  await safely("avisos de início", () =>
    EventLifecycleNotifications.notifyEventStarted(event, { manual, actor: notifyActor, excludeUserId }),
  );
};

/**
 * `upcoming → in_progress`. Automático (`schedule`/`sweeper`): silencioso quando não se aplica (arquivado,
 * despublicado, job velho, ainda não é hora). Manual: recusa com 409 fora de `upcoming`.
 * Se o evento já está `in_progress` mas os efeitos de início não terminaram, apenas os retoma.
 */
export const startEvent = async (eventId: string, opts: TransitionOptions): Promise<TransitionResult> => {
  const manual = opts.reason === "manual";
  const now = new Date();
  let snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);

  if (manual) {
    if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
    if (snapshot.isArchived) throw new ConflictError("Evento arquivado — desarquive para iniciar.", "EVENT_ARCHIVED");
    if (!describeLifecycleActions(snapshot).canStart) {
      throw new ConflictError(
        snapshot.status === "in_progress"
          ? "O evento já está em andamento."
          : `Evento com status "${snapshot.status ?? "draft"}" não pode ser iniciado agora.`,
      );
    }
  } else {
    if (!snapshot || !isLive(snapshot) || (snapshot.status !== "upcoming" && snapshot.status !== "in_progress")) {
      return { transitioned: false, skipped: "not_applicable" };
    }
    // Horário/job velho só importa quando ainda falta virar o status. Se o evento já está `in_progress`
    // (ex.: iniciado antes pelo organizador) só restam os efeitos pendentes — esses rodam independente do relógio.
    if (snapshot.status === "upcoming") {
      if (opts.scheduledFor && isJobStale("event-start", opts.scheduledFor, snapshot)) {
        return { transitioned: false, skipped: "stale" };
      }
      const start = getScheduledStartAt(snapshot);
      if (!start || start.getTime() > now.getTime() + SCHEDULE_CLOCK_TOLERANCE_MS) {
        return { transitioned: false, skipped: "not_due" };
      }
    }
  }

  let transitioned = false;
  if (snapshot?.status === "upcoming") {
    const flipped = await eventLifecycleRepo.transitionToInProgress(eventId, now);
    transitioned = !!flipped;
    if (!flipped && manual) {
      throw new ConflictError("O evento mudou de estado enquanto você o iniciava — atualize e tente de novo.");
    }
    snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  }

  // `actualStartAt` só existe em eventos iniciados pelo ciclo de vida agendado: evento antigo
  // em andamento não recebe retroativamente o aviso "começou".
  if (snapshot?.status === "in_progress" && snapshot.actualStartAt && !snapshot.lifecycle?.startEffectsDoneAt) {
    await runStartEffects(eventId, opts);
  }

  return { transitioned, event: manual || transitioned ? (await loadMappedEvent(eventId)) ?? undefined : undefined };
};

/**
 * `in_progress → closed` (encerrado). Automático: encadeia o início quando o fim venceu antes de o evento chegar a
 * iniciar (publicado com datas passadas, downtime). Manual: só de `in_progress`; se houver avaliações abertas
 * exige `acknowledgePending` (409 `EVENT_HAS_PENDING_EVALUATIONS` com o resumo em `details`).
 */
export const completeEvent = async (
  eventId: string,
  opts: TransitionOptions & { acknowledgePending?: boolean },
): Promise<TransitionResult> => {
  const manual = opts.reason === "manual";
  const now = new Date();
  let snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);

  if (manual) {
    if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");
    if (snapshot.isArchived) throw new ConflictError("Evento arquivado — desarquive para encerrar.", "EVENT_ARCHIVED");
    if (!describeLifecycleActions(snapshot).canComplete) {
      throw new ConflictError(
        snapshot.status === "upcoming"
          ? "O evento ainda não começou — inicie-o antes de encerrar (ou cancele-o)."
          : `Evento com status "${snapshot.status ?? "draft"}" não pode ser encerrado agora.`,
      );
    }
    const pending = await EventLifecycleNotifications.summarizePendingEvaluations(eventId);
    if (pending.total > 0 && !opts.acknowledgePending) {
      throw new ConflictError(
        `Há ${pending.total} ${pending.total === 1 ? "avaliação aberta" : "avaliações abertas"} de ${pending.evaluators} ${pending.evaluators === 1 ? "avaliador" : "avaliadores"}. Encerrar agora as marca como não avaliadas.`,
        EVENT_HAS_PENDING_EVALUATIONS_CODE,
        pending,
      );
    }
  } else {
    if (
      !snapshot ||
      !isLive(snapshot) ||
      (snapshot.status !== "upcoming" && snapshot.status !== "in_progress" && !isEventFinished(snapshot.status))
    ) {
      return { transitioned: false, skipped: "not_applicable" };
    }
    // Idem início: com o evento já encerrado (ex.: pelo organizador) só restam efeitos pendentes.
    if (!isEventFinished(snapshot.status)) {
      if (opts.scheduledFor && isJobStale("event-end", opts.scheduledFor, snapshot)) {
        return { transitioned: false, skipped: "stale" };
      }
      const end = getScheduledEndAt(snapshot);
      if (!end || end.getTime() > now.getTime() + SCHEDULE_CLOCK_TOLERANCE_MS) {
        return { transitioned: false, skipped: "not_due" };
      }
    }
  }

  // Fim venceu antes de o evento iniciar: o fim SEMPRE passa pelo início (nunca pula `upcoming` direto).
  if (snapshot?.status === "upcoming") {
    await startEvent(eventId, { reason: opts.reason === "manual" ? "schedule" : opts.reason });
    snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  }

  let transitioned = false;
  if (snapshot?.status === "in_progress") {
    // Queda entre a transição de início e seus efeitos: refaz antes de fechar, para que todo vínculo tenha
    // avaliação que possa virar `not_evaluated`.
    if (snapshot.actualStartAt && !snapshot.lifecycle?.startEffectsDoneAt) await runStartEffects(eventId, opts);

    for (const step of COMPLETE_PRE_STEPS) {
      await step.run(eventId);
    }
    const flipped = await eventLifecycleRepo.transitionToClosed(eventId, now);
    transitioned = !!flipped;
    if (!flipped && manual) {
      throw new ConflictError("O evento mudou de estado enquanto você o encerrava — atualize e tente de novo.");
    }
    snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  }

  if (isEventFinished(snapshot?.status) && snapshot?.actualEndAt && !snapshot.lifecycle?.endEffectsDoneAt) {
    // Congelar ANTES dos efeitos: relatórios `on_event_complete`/avisos leem o resultado definitivo. Sem `try`:
    // falha propaga (retry do job; o reconciliador retoma o encerrado sem `endEffectsDoneAt`) e o marcador só
    // entra no fim do congelamento, então refazer é seguro. Evento encerrado antigo (sem marcador, com
    // efeitos já feitos) não passa por aqui.
    if (!snapshot.lifecycle?.rankFrozenAt) await freezeEventResults(eventId, now);
    await runEndEffects(eventId, opts);
  }

  return { transitioned, event: manual || transitioned ? (await loadMappedEvent(eventId)) ?? undefined : undefined };
};
