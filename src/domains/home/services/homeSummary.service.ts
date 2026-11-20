import type { Types } from "mongoose";
import * as userRepo from "@domains/users/repositories/user.repository";
import {
  countPublishedEventsForMember,
  findFirstPublishedEventForMember,
  findLiveEventsByUserId,
} from "@domains/events/repositories/eventListing.repository";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { FormModel } from "@domains/forms/models/form.model";
import { listMyEvaluationsService } from "@domains/evaluations/services/evaluation.service";
import { resolveEventEndIso } from "@domains/evaluations/utils/evaluationListItem.helper";
import type { EvaluationStatus } from "@app-types/models/evaluation.model.types";
import { NotFoundError } from "@utils/errors";
import type {
  HomeClosedCardKind,
  HomeCurrentEvent,
  HomeEvaluationsCardKind,
  HomeEventsCardKind,
  HomeStatCard,
  HomeSummary,
} from "../dtos/home.dto";

const CURRENT_EVENTS_LIMIT = 10;
// "Pendente" = o avaliador ainda tem o que fazer (overdue e available são derivados do horário pelo service).
const PENDING_STATUSES: EvaluationStatus[] = ["available", "in_progress", "overdue"];
const CLOSED_STATUSES = { $in: ["closed", "completed"] };

const listMine = (uid: string, statuses: EvaluationStatus[], eventId?: string) =>
  listMyEvaluationsService({ requesterUid: uid, statuses, eventId, page: 1, limit: 1 });

/** Total de avaliações minhas (evento + apresentação) nos status dados — mesma derivação de "Minhas avaliações". */
const countMyEvaluations = async (uid: string, statuses: EvaluationStatus[], eventId?: string) =>
  (await listMine(uid, statuses, eventId)).total;

const toLocationLabel = (location: { name?: string | null; address?: string | null } | null | undefined) =>
  [location?.name, location?.address].filter(Boolean).join(" · ") || null;

const nameOf = (doc: unknown) => (doc as { name?: string } | null)?.name ?? null;

/** Encerrado desde `since` (fim real, ou o previsto quando não há real). */
const closedSince = (since: Date | null) =>
  since
    ? {
        status: CLOSED_STATUSES,
        $or: [{ actualEndAt: { $gte: since } }, { actualEndAt: null, effectiveEndAt: { $gte: since } }],
      }
    : { status: CLOSED_STATUSES };

/** Card de eventos: agendados → em andamento → rascunhos que organizo → total de que participo. */
async function resolveEventsCard(userId: Types.ObjectId, liveDocs: unknown[]): Promise<HomeStatCard<HomeEventsCardKind>> {
  const upcoming = { status: "upcoming" };
  const upcomingCount = await countPublishedEventsForMember(userId, upcoming);
  if (upcomingCount > 0) {
    const next = await findFirstPublishedEventForMember(userId, upcoming, { effectiveStartAt: 1, _id: 1 });
    return { kind: "upcoming", count: upcomingCount, detail: nameOf(next) };
  }

  const liveCount = await countPublishedEventsForMember(userId, { status: "in_progress" });
  if (liveCount > 0) return { kind: "live", count: liveCount, detail: nameOf(liveDocs[0]) };

  const draftFilter = { organizerIds: userId, isPublished: false, isDeleted: { $ne: true }, isArchived: { $ne: true } };
  const draftCount = await AcademicEventModel.countDocuments(draftFilter).exec();
  if (draftCount > 0) {
    const lastDraft = await AcademicEventModel.findOne(draftFilter).sort({ updatedAt: -1 }).select("name").lean().exec();
    return { kind: "drafts", count: draftCount, detail: nameOf(lastDraft) };
  }

  return { kind: "participating", count: await countPublishedEventsForMember(userId, {}), detail: null };
}

/** Card de encerrados: neste semestre → neste ano → desde o início (evento não acontece todo mês). */
async function resolveClosedCard(userId: Types.ObjectId): Promise<HomeStatCard<HomeClosedCardKind>> {
  const now = new Date();
  const steps: [HomeClosedCardKind, Date | null][] = [
    ["semester", new Date(now.getFullYear(), now.getMonth() < 6 ? 0 : 6, 1)],
    ["year", new Date(now.getFullYear(), 0, 1)],
    ["all", null],
  ];
  for (const [kind, since] of steps) {
    const filter = closedSince(since);
    const count = await countPublishedEventsForMember(userId, filter);
    if (count > 0 || kind === "all") {
      const last = count
        ? await findFirstPublishedEventForMember(userId, filter, { actualEndAt: -1, effectiveEndAt: -1, _id: -1 })
        : null;
      return { kind, count, detail: nameOf(last) };
    }
  }
  return { kind: "all", count: 0, detail: null };
}

/** Card de avaliações: pendentes → agendadas → meus formulários → tudo em dia. */
async function resolveEvaluationsCard(
  uid: string,
  userId: Types.ObjectId,
  pendingCount: number,
): Promise<HomeStatCard<HomeEvaluationsCardKind>> {
  if (pendingCount > 0) return { kind: "pending", count: pendingCount, detail: null };

  const scheduled = await listMine(uid, ["scheduled"]);
  if (scheduled.total > 0) {
    const first = scheduled.items[0] as { eventName?: string | null; projectName?: string | null } | undefined;
    return { kind: "scheduled", count: scheduled.total, detail: first?.eventName ?? first?.projectName ?? null };
  }

  // Sem nada para avaliar: atalho para os formulários da biblioteca (só para quem tem algum).
  const formFilter = { type: "single", ownerId: userId, status: { $ne: "archived" } };
  const formCount = await FormModel.countDocuments(formFilter).exec();
  if (formCount > 0) {
    const last = await FormModel.findOne(formFilter).sort({ updatedAt: -1 }).select("title").lean().exec();
    return { kind: "forms", count: formCount, detail: (last as { title?: string } | null)?.title ?? null };
  }

  return { kind: "clear", count: 0, detail: null };
}

/**
 * Topo do Home: eventos em andamento em que sou membro (slider) + os 4 cards de números.
 * Tudo pessoal — inclusive para o admin (a visão do sistema é o Painel do Admin).
 */
export async function getHomeSummaryService(uid: string): Promise<HomeSummary> {
  const user = await userRepo.findUserByUid(uid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  const userId = user._id as Types.ObjectId;

  const [liveDocs, pendingEvaluations, completedEvaluations] = await Promise.all([
    findLiveEventsByUserId(userId, CURRENT_EVENTS_LIMIT),
    countMyEvaluations(uid, PENDING_STATUSES),
    countMyEvaluations(uid, ["completed"]),
  ]);

  const [events, closedEvents, evaluations, currentEvents] = await Promise.all([
    resolveEventsCard(userId, liveDocs),
    resolveClosedCard(userId),
    resolveEvaluationsCard(uid, userId, pendingEvaluations),
    Promise.all(
      liveDocs.map(
        async (doc: any): Promise<HomeCurrentEvent> => ({
          id: String(doc._id),
          slug: doc.slug,
          name: doc.name,
          imageUrl: doc.image?.url ?? null,
          startAt: (doc.actualStartAt ?? doc.effectiveStartAt)?.toISOString?.() ?? null,
          endsAt: resolveEventEndIso(doc) ?? null,
          locationLabel: toLocationLabel(doc.location),
          pendingEvaluations: await countMyEvaluations(uid, PENDING_STATUSES, String(doc._id)),
        }),
      ),
    ),
  ]);

  return { stats: { events, closedEvents, evaluations, completedEvaluations }, currentEvents };
}
