import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { findEventsByUserIdentifiersPaginated } from "@domains/events/repositories/eventListing.repository";
import { findEventIdsForMember } from "@domains/events/repositories/eventMembers.repository";
import { findEventNamesByIds } from "@domains/events/repositories/eventCore.repository";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { ProjectRepository } from "@domains/projects/repositories/project.repository";
import { listFormsService } from "@domains/forms/services/form.services";
import { listReportsService } from "@domains/reports/services/reportStatus.service";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import {
  SearchQuery,
  SearchResult,
  SearchType,
  SEARCH_MIN_CHARS,
} from "../dtos/search.dto";

const EMPTY: SearchResult = { events: [], projects: [], forms: [], reports: [], evaluations: [] };

/** Projetos candidatos para achar avaliações pelo nome (avaliação não tem nome próprio). */
const EVALUATION_PROJECT_CANDIDATES = 50;

/**
 * Busca global do header (logado). Cada grupo reusa a consulta que a própria tela já usa, então o recorte de
 * acesso vem da mesma fonte: eventos e projetos dos eventos de que o usuário é membro, formulários próprios e dos
 * seus eventos (públicos de terceiros ficam de fora: não há para onde levar) e relatórios do escopo da biblioteca
 * (dono; admin vê todos). Avaliações: pelo nome do projeto, só as do próprio avaliador ou as de eventos em que ele
 * tem `canManageEvaluations`.
 * Pessoas ficam de fora (privacidade).
 */
export async function searchService(uid: string, { q, types, limit }: SearchQuery): Promise<SearchResult> {
  if (q.length < SEARCH_MIN_CHARS) return EMPTY;

  const userOid = await resolveUserObjectId(uid);
  if (!userOid) return EMPTY;

  const wants = (type: SearchType) => types.includes(type);
  const needsEventIds = wants("projects") || wants("forms") || wants("evaluations");
  const eventIds = needsEventIds ? await findEventIdsForMember(userOid) : [];

  const [events, projects, forms, reports, evaluations] = await Promise.all([
    wants("events") ? searchEvents(userOid, q, limit) : [],
    wants("projects") ? searchProjects(eventIds, q, limit) : [],
    wants("forms") ? searchForms(uid, String(userOid), eventIds, q, limit) : [],
    wants("reports") ? searchReports(uid, q, limit) : [],
    wants("evaluations") ? searchEvaluations(uid, String(userOid), eventIds, q, limit) : [],
  ]);

  return { events, projects, forms, reports, evaluations };
}

async function searchEvents(userOid: Parameters<typeof findEventIdsForMember>[0], q: string, limit: number) {
  const { events } = await findEventsByUserIdentifiersPaginated([userOid], 1, limit, { search: q });
  return events.map((event: any) => ({
    id: String(event._id),
    name: event.name,
    imageUrl: event.image?.url ?? null,
    status: event.status ?? null,
  }));
}

async function searchProjects(eventIds: string[], q: string, limit: number) {
  if (eventIds.length === 0) return [];
  const { items } = await ProjectRepository.findPaged({ eventIds, search: q, page: 1, limit, sort: "nameAsc" });
  const eventNames = await findEventNamesByIds([...new Set(items.map((p: any) => String(p.eventId)))]);
  return items.map((project: any) => ({
    id: String(project._id),
    name: project.name,
    avatarUrl: project.avatar ?? null,
    eventId: String(project.eventId),
    eventName: eventNames.get(String(project.eventId)) ?? null,
  }));
}

async function searchForms(uid: string, ownerId: string, eventIds: string[], q: string, limit: number) {
  const { items } = await listFormsService({ ownerIdOrEventIds: { ownerId, eventIds }, search: q, page: 1, limit });

  // Quem edita form de evento: `canManageResources` (a mesma checagem do handshake do Yjs do form-builder).
  const formEventIds = [...new Set(items.filter((f: any) => f.type === "event" && f.eventId).map((f: any) => String(f.eventId)))];
  const managed = new Set<string>();
  await Promise.all(
    formEventIds.map(async (eventId) => {
      const event = await getEventWithMembers(eventId);
      if (event && checkEventPermission(event, uid, "canManageResources")) managed.add(eventId);
    }),
  );

  return items.map((form: any) => {
    const eventId = form.type === "event" && form.eventId ? String(form.eventId) : null;
    return {
      id: String(form.id ?? form._id),
      title: form.title,
      status: form.status ?? null,
      eventId,
      canEdit: eventId ? managed.has(eventId) : String(form.ownerId) === ownerId,
    };
  });
}

async function searchEvaluations(uid: string, userId: string, eventIds: string[], q: string, limit: number) {
  if (eventIds.length === 0) return [];
  const { items: projects } = await ProjectRepository.findPaged({
    eventIds,
    search: q,
    page: 1,
    limit: EVALUATION_PROJECT_CANDIDATES,
  });
  if (projects.length === 0) return [];

  // Gestão só é checada nos eventos dos projetos que bateram — nunca em todos os eventos do usuário.
  const projectEventIds = [...new Set(projects.map((p: any) => String(p.eventId)))];
  const managedEventIds: string[] = [];
  await Promise.all(
    projectEventIds.map(async (eventId) => {
      const event = await getEventWithMembers(eventId);
      if (event && checkEventPermission(event, uid, "canManageEvaluations")) managedEventIds.push(eventId);
    }),
  );

  const rows = await EvaluationsRepository.findForSearch({
    projectIds: projects.map((p: any) => String(p._id)),
    evaluatorId: userId,
    managedEventIds,
    limit,
  });
  if (rows.length === 0) return [];

  const projectNames = new Map(projects.map((p: any) => [String(p._id), p.name as string]));
  const eventNames = await findEventNamesByIds([...new Set(rows.map((r: any) => String(r.eventId)).filter(Boolean))]);
  return rows.map((row: any) => ({
    id: String(row._id),
    projectName: projectNames.get(String(row.projectId)) ?? "Projeto",
    eventName: row.eventId ? (eventNames.get(String(row.eventId)) ?? null) : null,
    isMine: String(row.evaluatorId) === userId,
  }));
}

async function searchReports(uid: string, q: string, limit: number) {
  const { items } = await listReportsService({ requesterUid: uid, search: q, page: 1, limit });
  return items.map((report: any) => ({
    id: String(report.id ?? report._id),
    title: report.title,
    format: report.format ?? null,
  }));
}
