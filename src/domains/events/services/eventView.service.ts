import { Types } from "mongoose";
import * as projectRepo from "../../projects/repositories/project.repository";
import * as disciplineRepo from "../../discipline/repositories/discipline.repository";
import * as savedEventRepo from "../repositories/savedEvent.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { EventViewResponse } from "../dtos/eventView.dto";
import { computeEventMainTaskStatuses } from "./eventMainTasks.service";

/**
 * Monta a visão completa de um evento (já carregado por loadEvent) para a
 * página de visualização. Retorna dados do evento + recursos compactos
 * (projetos, disciplinas) em uma única chamada.
 * Forms, evaluations e reports retornam vazios até seus repositórios serem implementados.
 */
export const getEventView = async (
  event: AcademicEvent,
  uid: string,
): Promise<EventViewResponse> => {
  const eventId = event.id;
  const memberIds = event.memberIds ?? [];

  const isUserMember = (event.members ?? []).some((m) => m.uid === uid);
  const isUserOrganizer = (event.members ?? []).some(
    (m) => m.uid === uid && m.isOrganizer,
  );

  const reg = event.settings?.registration;
  const isOpenForRegistration = reg?.enabled === true;
  const allowsDirectJoin =
    isOpenForRegistration && reg?.requireApproval !== true;
  const maxParticipants = reg?.maxParticipants ?? null;
  const memberCount = memberIds.length;
  const availableVacancies =
    maxParticipants != null ? Math.max(0, maxParticipants - memberCount) : null;

  const [projectsResult, disciplinesRaw, disciplinesTotal, progressData, user] = await Promise.all([
    projectRepo.findProjectsPaged({ eventId, limit: 10 }),
    disciplineRepo.findDisciplines({ eventId, limit: 10 }),
    disciplineRepo.countDisciplines({ eventId }),
    computeEventMainTaskStatuses(event),
    userRepo.findUserByUid(uid),
  ]);

  const isSaved = user
    ? await savedEventRepo.isEventSavedByUser(
        new Types.ObjectId(eventId),
        user._id as Types.ObjectId,
      )
    : false;

  const projects = projectsResult.items.map((p: any) => ({
    id: String(p._id),
    name: p.name,
    avatarUrl: p.image?.url ?? null,
    description: p.description ?? null,
    status: p.status ?? undefined,
    groupMembers: p.groupMembers ?? [],
    membersCount: (p.groupMembers ?? []).length,
  }));

  const disciplines = (disciplinesRaw as any[]).map((d: any) => ({
    id: String(d._id),
    name: d.name,
    avatarUrl: d.image?.url ?? null,
    description: d.description ?? null,
  }));

  return {
    id: eventId,
    name: event.name,
    slug: event.slug ?? "",
    shortDescription: event.shortDescription ?? null,
    description: event.description ?? null,
    status: event.status ?? undefined,
    imageUrl: event.image?.url ?? null,
    period: event.period ?? null,
    location: event.location ?? null,
    isPublished: event.isPublished ?? false,
    publishedAt: event.publishedAt
      ? new Date(event.publishedAt).toISOString()
      : null,
    setupPercent: progressData.progress,
    memberCount,
    projectCount: (event.projectIds ?? []).length,
    isUserMember,
    isUserOrganizer,
    isSaved,
    isOpenForRegistration,
    allowsDirectJoin,
    availableVacancies,
    createdAt: new Date((event as any).createdAt).toISOString(),
    resources: {
      projects: { items: projects, total: projectsResult.total },
      disciplines: { items: disciplines, total: disciplinesTotal },
      forms: { items: [], total: 0 },
      evaluations: { items: [], total: 0 },
      reports: { items: [], total: 0 },
    },
  };
};
