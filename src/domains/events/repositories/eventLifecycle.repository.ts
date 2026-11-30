import { Types } from "mongoose";
import { AcademicEventModel } from "../models/event.model";
import { EVENT_FINISHED_STATUSES } from "@app-types/features/event/event.structure.types";

/** Soft delete do evento via lifecycle plugin (isDeleted = true). */
export const softDeleteEvent = async (
  eventId: string | Types.ObjectId,
  deletedById?: Types.ObjectId
) => {
  const update: Record<string, unknown> = {
    isDeleted: true,
    deletedAt: new Date(),
  };
  if (deletedById) update.deletedBy = deletedById;
  return AcademicEventModel.findByIdAndUpdate(eventId, update, { new: true }).exec();
};

/** Arquiva o evento. Retorna null se já estava arquivado (idempotência do caller). */
export const archiveEvent = async (
  eventId: string | Types.ObjectId,
  archivedById?: Types.ObjectId,
) => {
  return AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isArchived: { $ne: true } },
    {
      $set: {
        isArchived: true,
        archivedAt: new Date(),
        archivedBy: archivedById ?? null,
      },
    },
    { new: true },
  ).exec();
};

/** Desarquiva o evento. Retorna null se já não estava arquivado (idempotência do caller). */
export const unarchiveEvent = async (eventId: string | Types.ObjectId) => {
  return AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isArchived: true },
    { $set: { isArchived: false, archivedAt: null, archivedBy: null } },
    { new: true },
  ).exec();
};

/**
 * Estado operacional do ciclo de vida zerado ao publicar e ao despublicar: nada de uma publicação anterior
 * (prorrogação, horários reais, marcadores de efeitos) pode vazar para a próxima — sem isso, republicar
 * não refaria as avaliações/avisos de início.
 */
const RESET_LIFECYCLE_STATE = {
  extendedEndAt: null,
  actualStartAt: null,
  actualEndAt: null,
  lifecycle: {},
} as const;

/**
 * Publica o evento (`draft → upcoming`). O filtro é a guarda atômica contra publicação concorrente:
 * retorna null se já estava publicado, arquivado, removido ou fora de `draft` (`status` ausente em
 * documentos antigos conta como draft) — o caller traduz isso em 409.
 */
export const publishEvent = async (eventId: string | Types.ObjectId) => {
  return AcademicEventModel.findOneAndUpdate(
    {
      _id: eventId,
      isPublished: { $ne: true },
      isArchived: { $ne: true },
      isDeleted: { $ne: true },
      status: { $in: ["draft", null] },
    },
    { $set: { isPublished: true, publishedAt: new Date(), status: "upcoming", ...RESET_LIFECYCLE_STATE } },
    { new: true },
  ).exec();
};

/**
 * Despublica o evento (`upcoming|in_progress → draft`). Retorna null se não estava publicado OU se já terminou
 * (`closed`/`completed`/`cancelled` não voltam a rascunho — isso ressuscitaria um evento encerrado). O caller distingue
 * os dois casos para devolver a mensagem certa.
 */
export const unpublishEvent = async (eventId: string | Types.ObjectId) => {
  return AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isPublished: true, status: { $in: ["upcoming", "in_progress"] } },
    { $set: { isPublished: false, publishedAt: null, status: "draft", ...RESET_LIFECYCLE_STATE } },
    { new: true },
  ).exec();
};

// ─── Ciclo de vida agendado (Fase 2) ───────────────────────────────────────────────────────────────────
// Todas as transições são findOneAndUpdate com o estado de origem no filtro: só UM executor vence a corrida
// (job × reconciliador × endpoint manual) e os perdedores recebem null.

/** Publicado e vivo (não arquivado/removido) — pré-condição de qualquer transição automática. */
const LIVE_PUBLISHED = {
  isPublished: true,
  isArchived: { $ne: true },
  isDeleted: { $ne: true },
} as const;

/** `upcoming → in_progress`, gravando o início real. */
export const transitionToInProgress = (eventId: string | Types.ObjectId, now: Date) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: eventId, ...LIVE_PUBLISHED, status: "upcoming" },
    { $set: { status: "in_progress", actualStartAt: now } },
    { new: true },
  ).exec();

/** `in_progress → closed` (encerrado), gravando o fim real. */
export const transitionToClosed = (eventId: string | Types.ObjectId, now: Date) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: eventId, ...LIVE_PUBLISHED, status: "in_progress" },
    { $set: { status: "closed", actualEndAt: now } },
    { new: true },
  ).exec();

/** `closed → completed` (concluído: tarefas principais 100%). CAS: só um executor vence; os demais recebem null. */
export const transitionToCompleted = (eventId: string | Types.ObjectId) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isDeleted: { $ne: true }, status: "closed" },
    { $set: { status: "completed" } },
    { new: true },
  ).exec();

/** `draft|upcoming|in_progress → cancelled` (rascunho antigo sem status conta como draft). Não exige publicado. */
export const transitionToCancelled = (eventId: string | Types.ObjectId, now: Date, reason: string) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isDeleted: { $ne: true }, status: { $in: ["draft", "upcoming", "in_progress", null] } },
    { $set: { status: "cancelled", "lifecycle.cancelledAt": now, "lifecycle.cancelReason": reason } },
    { new: true },
  ).exec();

/**
 * `cancelled → draft` (retirar o cancelamento): despublica, zera o ciclo de vida (início/fim reais, prorrogação,
 * resultados, motivo) e as conquistas das fases de execução (3–4), que voltam a valer no próximo ciclo.
 */
export const transitionCancelledToDraft = (eventId: string | Types.ObjectId) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isDeleted: { $ne: true }, isArchived: { $ne: true }, status: "cancelled" },
    {
      $set: { status: "draft", isPublished: false, publishedAt: null, ...RESET_LIFECYCLE_STATE },
      $pull: { completedMainTasks: { $in: ["published", "responses", "closed", "report"] }, completedMainPhases: { $in: [3, 4] } },
    },
    { new: true },
  ).exec();

/**
 * Grava a prorrogação. O filtro inclui o fim observado pelo caller: duas prorrogações concorrentes não se
 * atropelam (a segunda recebe null e o endpoint devolve 409).
 */
export const setExtendedEndAt = (
  eventId: string | Types.ObjectId,
  expected: { previousEndAt: Date; newEndAt: Date; reason: string; now: Date },
) =>
  AcademicEventModel.findOneAndUpdate(
    {
      _id: eventId,
      ...LIVE_PUBLISHED,
      status: { $in: ["upcoming", "in_progress"] },
      $or: [
        { extendedEndAt: expected.previousEndAt },
        { extendedEndAt: null, effectiveEndAt: expected.previousEndAt },
      ],
    },
    {
      $set: {
        extendedEndAt: expected.newEndAt,
        "lifecycle.lastExtension": {
          previousEndAt: expected.previousEndAt,
          newEndAt: expected.newEndAt,
          reason: expected.reason,
          at: expected.now,
        },
      },
    },
    { new: true },
  ).exec();

/**
 * Reivindica os efeitos de início (activity/socket/notificações) de forma atômica: só quem vê o marcador
 * vazio vence e os executa — um retry ou o reconciliador concorrente recebe null e não duplica avisos.
 */
export const claimStartEffects = (eventId: string | Types.ObjectId, now: Date) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: eventId, "lifecycle.startEffectsDoneAt": null },
    { $set: { "lifecycle.startEffectsDoneAt": now, "lifecycle.lastTransitionError": null } },
    { new: true },
  ).exec();

/** Idem para os efeitos de encerramento. */
export const claimEndEffects = (eventId: string | Types.ObjectId, now: Date) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: eventId, "lifecycle.endEffectsDoneAt": null },
    { $set: { "lifecycle.endEffectsDoneAt": now, "lifecycle.lastTransitionError": null } },
    { new: true },
  ).exec();

/**
 * Libera os resultados (Fase 6). CAS: só UM executor vence e só com o evento encerrado, congelado, vivo (não
 * arquivado/removido) e ainda não publicado — o caller distingue o motivo da recusa relendo o snapshot.
 */
export const claimResultsPublication = (eventId: string | Types.ObjectId, now: Date, by: Types.ObjectId | null) =>
  AcademicEventModel.findOneAndUpdate(
    {
      _id: eventId,
      status: { $in: EVENT_FINISHED_STATUSES },
      isDeleted: { $ne: true },
      isArchived: { $ne: true },
      "lifecycle.rankFrozenAt": { $ne: null },
      "lifecycle.resultsPublishedAt": null,
    },
    { $set: { "lifecycle.resultsPublishedAt": now, "lifecycle.resultsPublishedBy": by } },
    { new: true },
  ).exec();

/** Reivindica o direito de avisar (#19/#21) — set-once: só a primeira publicação do evento notifica. */
export const claimResultsNotice = async (eventId: string | Types.ObjectId, now: Date): Promise<boolean> => {
  const claimed = await AcademicEventModel.findOneAndUpdate(
    { _id: eventId, "lifecycle.resultsNoticeSentAt": null },
    { $set: { "lifecycle.resultsNoticeSentAt": now } },
    { new: true, projection: { _id: 1 } },
  ).exec();
  return claimed !== null;
};

/** Retira os resultados do público. Retorna null se não estavam publicados (idempotência do caller). */
export const clearResultsPublication = (eventId: string | Types.ObjectId) =>
  AcademicEventModel.findOneAndUpdate(
    { _id: eventId, isDeleted: { $ne: true }, "lifecycle.resultsPublishedAt": { $ne: null } },
    { $set: { "lifecycle.resultsPublishedAt": null, "lifecycle.resultsPublishedBy": null } },
    { new: true },
  ).exec();

export const setTransitionError = (
  eventId: string | Types.ObjectId,
  error: { kind: "start" | "complete"; message: string; at: Date; attempts: number },
) => AcademicEventModel.updateOne({ _id: eventId }, { $set: { "lifecycle.lastTransitionError": error } }).exec();

/** Campos que as regras de ciclo de vida leem (evita trazer o documento inteiro a cada minuto). */
const LIFECYCLE_SNAPSHOT_SELECT =
  "name image status isPublished isArchived isDeleted effectiveStartAt effectiveEndAt extendedEndAt actualStartAt actualEndAt lifecycle organizerIds memberIds";

/** Snapshot lean do evento (inclui membros para as notificações). */
export const findLifecycleSnapshotById = (eventId: string | Types.ObjectId) =>
  AcademicEventModel.findById(eventId).select(LIFECYCLE_SNAPSHOT_SELECT).lean().exec();

/** Eventos publicados/vivos `upcoming` com início vencido antes de `cutoff` (a regra fina é `detectDueTransition`). */
export const findUpcomingStartedBefore = (cutoff: Date, limit = 200) =>
  AcademicEventModel.find({ ...LIVE_PUBLISHED, status: "upcoming", effectiveStartAt: { $lte: cutoff } })
    .select(LIFECYCLE_SNAPSHOT_SELECT)
    .limit(limit)
    .lean()
    .exec();

/** `in_progress` cujo fim (prorrogado ou não) venceu antes de `cutoff` — uma prorrogação adia o vencimento. */
export const findInProgressEndedBefore = (cutoff: Date, limit = 200) =>
  AcademicEventModel.find({
    ...LIVE_PUBLISHED,
    status: "in_progress",
    $or: [{ extendedEndAt: { $lte: cutoff } }, { extendedEndAt: null, effectiveEndAt: { $lte: cutoff } }],
  })
    .select(LIFECYCLE_SNAPSHOT_SELECT)
    .limit(limit)
    .lean()
    .exec();

/** `in_progress` sem o marcador de efeitos de início, para retomada. */
export const findInProgressWithoutStartEffects = (limit = 100) =>
  AcademicEventModel.find({
    ...LIVE_PUBLISHED,
    status: "in_progress",
    actualStartAt: { $ne: null },
    "lifecycle.startEffectsDoneAt": null,
  })
    .select(LIFECYCLE_SNAPSHOT_SELECT)
    .limit(limit)
    .lean()
    .exec();

/** Encerrado (`closed`/`completed`) sem o marcador de efeitos finais, para retomada. */
export const findClosedWithoutEndEffects = (limit = 100) =>
  AcademicEventModel.find({
    ...LIVE_PUBLISHED,
    status: { $in: EVENT_FINISHED_STATUSES },
    actualEndAt: { $ne: null },
    "lifecycle.endEffectsDoneAt": null,
  })
    .select(LIFECYCLE_SNAPSHOT_SELECT)
    .limit(limit)
    .lean()
    .exec();

/**
 * Candidatos a "cura de jobs": todo `in_progress` (precisa do job de fim) e os `upcoming` que começam dentro
 * do horizonte. Eventos mais distantes têm os jobs criados na publicação e só entram aqui quando se aproximam.
 */
export const findEventsForJobHealing = (horizonEnd: Date, limit = 300) =>
  AcademicEventModel.find({
    ...LIVE_PUBLISHED,
    $or: [{ status: "in_progress" }, { status: "upcoming", effectiveStartAt: { $lte: horizonEnd } }],
  })
    .select(LIFECYCLE_SNAPSHOT_SELECT)
    .limit(limit)
    .lean()
    .exec();
