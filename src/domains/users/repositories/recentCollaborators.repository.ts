import { Types } from "mongoose";
import { UserModel } from "../models/user.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventMembershipModel } from "@domains/events/models/eventMembership.model";
import { buildPublicEventFilter } from "@domains/public/helpers/publicVisibility.helper";
import { CompactAppUser } from "@app-types/user/user.types";
import { CompactRecentEventItem } from "@app-types/features/event/event.item.types";
import { mapToCompactAppUser } from "../helpers/format.helpers";
import { rankRecentCollaborators, type RecentLink } from "../helpers/recentCollaborators.helper";

/** Quantos eventos acompanham cada colaborador (o card mostra o mais recente). */
const EVENTS_PREVIEW = 2;

/**
 * Custo limitado POR CONSTRUÇÃO: as duas varreduras andam do mais novo para o mais antigo em lotes e param ao juntar
 * pessoas suficientes ou ao atingir o teto de linhas examinadas — nunca leem "tudo". O teto só pesa no caso
 * patológico em que quase tudo é oculto (aí a lista pode vir menor, nunca a consulta maior).
 */
const MEMBERSHIP_BATCH = 100;
const MEMBERSHIP_SCAN_CAP = 1000;
const EVENT_BATCH = 20;
const EVENT_SCAN_CAP = 200;

/** A lista é igual para todo mundo (só muda se o visitante está logado), então vale um cache curto no processo. */
const CACHE_TTL_MS = 60_000;

export type RecentCollaborator = CompactAppUser & { recentEvents: CompactRecentEventItem[] };

interface PublicEventRow {
  _id: Types.ObjectId;
  name: string;
  slug?: string;
  createdAt: Date;
  organizerIds?: Types.ObjectId[];
}

interface Eligible {
  events: Map<string, { name: string; slug?: string }>;
  users: Map<string, { user: RecentCollaborator; uid: string }>;
}

const toEventItem = (id: string, event: { name: string; slug?: string }): CompactRecentEventItem => ({
  id,
  name: event.name,
  ...(event.slug ? { slug: event.slug } : {}),
});

/** Eventos que a área pública mostra e que não escondem os membros (`display.showMembers = false`). */
const publicEventFilter = (authenticated: boolean) => ({
  ...buildPublicEventFilter({ viewer: { authenticated }, mode: "list" }),
  "settings.display.showMembers": { $ne: false },
});

const findEligibleUsers = async (ids: string[]) => {
  if (ids.length === 0) return [];
  return UserModel.find({
    _id: { $in: ids.map((id) => new Types.ObjectId(id)) },
    isDeleted: false,
    isProfilePrivate: { $ne: true },
  })
    .select("username name avatar role uid")
    .lean();
};

/** Entradas mais recentes (auditoria de vínculo), em lotes por cursor (`joinedAt`, `_id`); só o que é elegível vira vínculo. */
const scanMemberships = async (authenticated: boolean, want: number, found: Eligible): Promise<RecentLink[]> => {
  const links: RecentLink[] = [];
  const distinct = new Set<string>();
  let cursor: { joinedAt: Date; _id: Types.ObjectId } | null = null;

  for (let scanned = 0; scanned < MEMBERSHIP_SCAN_CAP && distinct.size < want; scanned += MEMBERSHIP_BATCH) {
    const rows: { _id: Types.ObjectId; eventId: Types.ObjectId; userId: Types.ObjectId; joinedAt: Date }[] =
      await EventMembershipModel.find(
        cursor
          ? { $or: [{ joinedAt: { $lt: cursor.joinedAt } }, { joinedAt: cursor.joinedAt, _id: { $lt: cursor._id } }] }
          : {},
      )
        .sort({ joinedAt: -1, _id: -1 })
        .limit(MEMBERSHIP_BATCH)
        .select("eventId userId joinedAt")
        .lean();
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1];

    const eventIds = [...new Set(rows.map((row) => String(row.eventId)))];
    const userIds = [...new Set(rows.map((row) => String(row.userId)))];
    const [events, users] = await Promise.all([
      AcademicEventModel.find({ _id: { $in: eventIds }, ...publicEventFilter(authenticated) })
        .select("name slug")
        .lean<PublicEventRow[]>(),
      findEligibleUsers(userIds),
    ]);
    const eventsById = new Map(events.map((event) => [String(event._id), event]));
    const usersById = new Map(users.map((user) => [String(user._id), user]));

    for (const row of rows) {
      const eventId = String(row.eventId);
      const userId = String(row.userId);
      const event = eventsById.get(eventId);
      const user = usersById.get(userId);
      if (!event || !user) continue;
      found.events.set(eventId, event);
      found.users.set(userId, { user: { ...mapToCompactAppUser(user), recentEvents: [] }, uid: String(user.uid) });
      links.push({ userId, eventId, at: new Date(row.joinedAt).getTime() });
      distinct.add(userId);
    }
  }
  return links;
};

/**
 * Organizadores não têm registro de entrada: contam pela criação do evento. Varre os eventos públicos do mais novo
 * ao mais antigo (cursor por `createdAt`, `_id`) até juntar organizadores suficientes.
 */
const scanOrganizers = async (authenticated: boolean, want: number, found: Eligible): Promise<RecentLink[]> => {
  const links: RecentLink[] = [];
  const distinct = new Set<string>();
  let cursor: { createdAt: Date; _id: Types.ObjectId } | null = null;

  for (let scanned = 0; scanned < EVENT_SCAN_CAP && distinct.size < want; scanned += EVENT_BATCH) {
    const events: PublicEventRow[] = await AcademicEventModel.find({
      ...publicEventFilter(authenticated),
      ...(cursor
        ? { $or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }] }
        : {}),
    })
      .sort({ createdAt: -1, _id: -1 })
      .limit(EVENT_BATCH)
      .select("name slug createdAt organizerIds")
      .lean<PublicEventRow[]>();
    if (events.length === 0) break;
    cursor = events[events.length - 1];

    const users = await findEligibleUsers([
      ...new Set(events.flatMap((event) => (event.organizerIds ?? []).map(String))),
    ]);
    const usersById = new Map(users.map((user) => [String(user._id), user]));

    for (const event of events) {
      for (const organizerId of event.organizerIds ?? []) {
        const userId = String(organizerId);
        const user = usersById.get(userId);
        if (!user) continue;
        found.events.set(String(event._id), event);
        found.users.set(userId, { user: { ...mapToCompactAppUser(user), recentEvents: [] }, uid: String(user.uid) });
        links.push({ userId, eventId: String(event._id), at: new Date(event.createdAt).getTime() });
        distinct.add(userId);
      }
    }
  }
  return links;
};

/**
 * Cada varredura devolve as suas `want` pessoas mais recentes; o topo `want` da união está sempre contido nas duas
 * listas (a recência de quem é de uma fonte só não depende da outra), então basta juntar, ordenar e cortar.
 */
const buildRecentCollaborators = async (authenticated: boolean, want: number) => {
  const found: Eligible = { events: new Map(), users: new Map() };
  const [memberLinks, organizerLinks] = await Promise.all([
    scanMemberships(authenticated, want, found),
    scanOrganizers(authenticated, want, found),
  ]);

  return rankRecentCollaborators([...memberLinks, ...organizerLinks])
    .slice(0, want)
    .flatMap((row) => {
      const entry = found.users.get(row.userId);
      if (!entry) return [];
      const recentEvents = row.events.slice(0, EVENTS_PREVIEW).flatMap(({ eventId }) => {
        const event = found.events.get(eventId);
        return event ? [toEventItem(eventId, event)] : [];
      });
      return [{ uid: entry.uid, user: { ...entry.user, recentEvents } }];
    });
};

const cache = new Map<string, { at: number; rows: { uid: string; user: RecentCollaborator }[] }>();

/**
 * "Colaboradores recentes" é uma lista PÚBLICA, igual para todo mundo (não depende de quem está olhando):
 * as pessoas que entraram há mais pouco tempo em eventos que a área pública já mostra.
 *
 * - Eventos: só os visíveis ao público (`buildPublicEventFilter`) e que não escondem os membros.
 * - Pessoas: membros (data = `EventMembership.joinedAt`) e organizadores (data = criação do evento). A recência
 *   da pessoa é a sua entrada mais recente; uma linha por pessoa.
 * - Fora: contas apagadas, perfis privados (participação em evento é dado do perfil) e a própria pessoa logada.
 * - Nunca devolve e-mail (mesma regra das demais listas de colaboradores).
 * - Cache de 60s no processo, por "logado/anônimo" (logado também enxerga eventos `internal`); a exclusão da
 *   própria pessoa é feita depois, então o cache serve a todos.
 */
export async function findRecentCollaboratorsLean({
  limit,
  viewerUid,
}: {
  limit: number;
  viewerUid?: string;
}): Promise<RecentCollaborator[]> {
  const authenticated = Boolean(viewerUid);
  const key = `${authenticated}:${limit}`;

  let entry = cache.get(key);
  if (!entry || Date.now() - entry.at > CACHE_TTL_MS) {
    // +1: sobra uma pessoa para o caso de a própria logada estar na lista.
    entry = { at: Date.now(), rows: await buildRecentCollaborators(authenticated, limit + 1) };
    cache.set(key, entry);
  }

  return entry.rows
    .filter((row) => row.uid !== viewerUid)
    .slice(0, limit)
    .map((row) => row.user);
}
