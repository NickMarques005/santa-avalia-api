import { Types } from "mongoose";
import * as projectRepo from "../../projects/repositories/project.repository";
import * as savedEventRepo from "../repositories/savedEvent.repository";
import * as userRepo from "../../users/repositories/user.repository";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { isRegistrationOpen, requiresJoinApproval } from "../helpers/eventItemMapper.helper";
import {
  EventViewEvaluationItem,
  EventViewFormItem,
  EventViewPagedResourceItemMap,
  EventViewPagedResourceType,
  EventViewReportItem,
  EventViewResourceBucket,
  EventViewResourcePage,
  EventViewResponse,
} from "../dtos/eventView.dto";
import { computeEventMainTaskStatuses } from "./eventMainTasks.service";
import { checkEventPermission } from "../helpers/checkEventPermission.helper";
import {
  buildDisciplinesBucket,
  buildEvaluationsBucket,
  buildFormsBucket,
  buildReportsBucket,
  restrictedBucket,
  toViewProjectItem,
  ViewResourcePaging,
} from "../helpers/eventViewResources.helper";
import { isPublicEventStatus } from "../../public/helpers/publicVisibility.helper";

/**
 * Quem pode ver o quê no `/view` — a mesma régua das rotas que listam cada
 * recurso (membro / canManageEvaluations / canGenerateReports, admin sempre).
 * Disciplinas são públicas. Compartilhado entre o resumo (`getEventView`) e a
 * listagem paginada (`getEventViewResourcePage`) pra os dois nunca divergirem.
 */
const resolveViewResourceAccess = async (event: AcademicEvent, uid: string) => {
  const isUserMember = (event.members ?? []).some((m) => m.uid === uid);
  const user = await userRepo.findUserByUid(uid);
  const isAdmin = user?.role === "administrador";

  return {
    user,
    isUserMember,
    canSee: {
      disciplines: true,
      forms: isAdmin || isUserMember,
      evaluations: isAdmin || checkEventPermission(event, uid, "canManageEvaluations"),
      reports: isAdmin || checkEventPermission(event, uid, "canGenerateReports"),
    } satisfies Record<EventViewPagedResourceType, boolean>,
  };
};

const toIso = (value?: Date | string | null) => (value ? new Date(value).toISOString() : null);

/**
 * Monta a visão completa de um evento (já carregado por loadEvent) para a
 * página de visualização. Retorna dados do evento + recursos compactos
 * (projetos, disciplinas, formulários, avaliações, relatórios) em uma única
 * chamada.
 *
 * Esta rota também serve eventos públicos a quem não é membro, então
 * formulários/avaliações/relatórios só são buscados com a mesma régua das
 * rotas que os listam (membro / canManageEvaluations / canGenerateReports,
 * admin sempre); sem permissão o bucket sai `restricted` e vazio.
 */
export const getEventView = async (
  event: AcademicEvent,
  uid: string,
): Promise<EventViewResponse> => {
  const eventId = event.id;
  const memberIds = event.memberIds ?? [];

  const isUserOrganizer = (event.members ?? []).some(
    (m) => m.uid === uid && m.isOrganizer,
  );

  const reg = event.settings?.registration;
  const isOpenForRegistration = isRegistrationOpen(reg, event.status);
  const allowsDirectJoin =
    isOpenForRegistration && !requiresJoinApproval(reg, event.isPublished);
  const maxParticipants = reg?.maxParticipants ?? null;
  const memberCount = memberIds.length;
  const availableVacancies =
    maxParticipants != null ? Math.max(0, maxParticipants - memberCount) : null;

  const { user, isUserMember, canSee } = await resolveViewResourceAccess(event, uid);

  const [projectsResult, disciplines, progressData, forms, evaluations, reports] =
    await Promise.all([
      projectRepo.findProjectsPaged({ eventId, limit: 10 }),
      buildDisciplinesBucket(eventId),
      computeEventMainTaskStatuses(event),
      canSee.forms ? buildFormsBucket(eventId) : restrictedBucket<EventViewFormItem>(),
      canSee.evaluations ? buildEvaluationsBucket(eventId) : restrictedBucket<EventViewEvaluationItem>(),
      canSee.reports ? buildReportsBucket(eventId) : restrictedBucket<EventViewReportItem>(),
    ]);

  const isSaved = user
    ? await savedEventRepo.isEventSavedByUser(
        new Types.ObjectId(eventId),
        user._id as Types.ObjectId,
      )
    : false;

  const projects = projectsResult.items.map(toViewProjectItem);

  return {
    id: eventId,
    name: event.name,
    slug: event.slug ?? "",
    shortDescription: event.shortDescription ?? null,
    description: event.description ?? null,
    status: event.status ?? undefined,
    imageUrl: event.image?.url ?? null,
    period: event.period ?? null,
    effectiveStartAt: toIso(event.effectiveStartAt),
    effectiveEndAt: toIso(event.effectiveEndAt),
    extendedEndAt: toIso(event.extendedEndAt),
    location: event.location ?? null,
    isPublished: event.isPublished ?? false,
    // Mesma régua de buildPublicEventFilter (modo detalhe, visitante logado).
    hasPublicPage:
      !!event.isPublished &&
      !(event as { isArchived?: boolean }).isArchived &&
      isPublicEventStatus(event.status) &&
      (event as any).settings?.visibility !== "private",
    publishedAt: event.publishedAt
      ? new Date(event.publishedAt).toISOString()
      : null,
    setupPercent: progressData.progress,
    memberCount,
    projectCount: projectsResult.total,
    isUserMember,
    isUserOrganizer,
    isSaved,
    isOpenForRegistration,
    allowsDirectJoin,
    availableVacancies,
    createdAt: new Date((event as any).createdAt).toISOString(),
    resources: {
      projects: { items: projects, total: projectsResult.total },
      disciplines,
      forms,
      evaluations,
      reports,
    },
  };
};

const PAGED_BUILDERS: {
  [K in EventViewPagedResourceType]: (
    eventId: string,
    paging?: ViewResourcePaging,
  ) => Promise<EventViewResourceBucket<EventViewPagedResourceItemMap[K]>>;
} = {
  disciplines: buildDisciplinesBucket,
  forms: buildFormsBucket,
  evaluations: buildEvaluationsBucket,
  reports: buildReportsBucket,
};

/**
 * Uma página de um recurso do evento — o "ver todos" do resumo do `/view`, que
 * só traz uma prévia. Mesma régua de acesso do resumo: sem permissão a página
 * sai vazia e `restricted` (nenhuma busca é feita). A visibilidade do evento
 * (privado só pra membros) é checada antes, no controller, como no `/view`.
 */
export const getEventViewResourcePage = async <K extends EventViewPagedResourceType>(
  event: AcademicEvent,
  uid: string,
  type: K,
  paging: Required<ViewResourcePaging>,
): Promise<EventViewResourcePage<K>> => {
  const { canSee } = await resolveViewResourceAccess(event, uid);

  const bucket: EventViewResourceBucket<EventViewPagedResourceItemMap[K]> = canSee[type]
    ? await PAGED_BUILDERS[type](event.id, paging)
    : restrictedBucket<EventViewPagedResourceItemMap[K]>();

  return {
    ...bucket,
    page: paging.page,
    limit: paging.limit,
    totalPages: Math.ceil(bucket.total / paging.limit),
  };
};
