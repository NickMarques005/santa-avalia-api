import { ProjectModel } from "@domains/projects/models/project.model";
import { FormModel } from "@domains/forms/models/form.model";
import * as formRepo from "../../forms/repositories/form.repository";
import * as disciplineRepo from "../../disciplines/repositories/discipline.repository";
import { EvaluationsRepository } from "../../evaluations/repositories/evaluations.repository";
import * as reportRepo from "../../reports/repositories/report.repository";
import * as projectRepo from "../../projects/repositories/project.repository";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import {
  EventViewDisciplineItem,
  EventViewEvaluationItem,
  EventViewFormItem,
  EventViewProjectItem,
  EventViewReportItem,
  EventViewResourceBucket,
} from "../dtos/eventView.dto";

/** Quantos itens cada recurso devolve no resumo — o resto só entra em `total`. */
export const VIEW_RESOURCE_PREVIEW_LIMIT = 10;

/** Teto de itens por página na listagem paginada (`/view/resources/:type`). */
export const VIEW_RESOURCE_MAX_PAGE_SIZE = 50;

/** Sem argumento, os builders devolvem a prévia do resumo (página 1, `VIEW_RESOURCE_PREVIEW_LIMIT`). */
export interface ViewResourcePaging {
  page?: number;
  limit?: number;
}

const resolvePaging = ({ page = 1, limit = VIEW_RESOURCE_PREVIEW_LIMIT }: ViewResourcePaging = {}) => {
  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.min(VIEW_RESOURCE_MAX_PAGE_SIZE, Math.max(1, Math.floor(limit)));
  return { page: safePage, limit: safeLimit, skip: (safePage - 1) * safeLimit };
};

/** Bucket de um recurso que o solicitante não pode ver: vazio, mas sinalizado. */
export const restrictedBucket = <T>(): EventViewResourceBucket<T> => ({
  items: [],
  total: 0,
  restricted: true,
});

/** Projeto no formato compacto do resumo (`/view`) e da aba Geral do live. */
export const toViewProjectItem = (p: any): EventViewProjectItem => ({
  id: String(p._id),
  name: p.name,
  avatarUrl: p.image?.url ?? null,
  description: p.description ?? null,
  status: p.status ?? undefined,
  groupMembers: p.groupMembers ?? [],
  membersCount: (p.groupMembers ?? []).length,
});

export const buildProjectsBucket = async (
  eventId: string,
  limit = VIEW_RESOURCE_PREVIEW_LIMIT,
): Promise<EventViewResourceBucket<EventViewProjectItem>> => {
  const { items, total } = await projectRepo.findProjectsPaged({ eventId, limit });
  return { items: items.map(toViewProjectItem), total };
};

export const buildDisciplinesBucket = async (
  eventId: string,
  paging?: ViewResourcePaging,
): Promise<EventViewResourceBucket<EventViewDisciplineItem>> => {
  const { skip, limit } = resolvePaging(paging);
  const [disciplines, total] = await Promise.all([
    disciplineRepo.findDisciplines({ eventId, skip, limit }),
    disciplineRepo.countDisciplines({ eventId }),
  ]);

  return {
    items: (disciplines as any[]).map((d) => ({
      id: String(d._id),
      name: d.name,
      avatarUrl: d.image?.url ?? null,
      description: d.description ?? null,
    })),
    total,
  };
};

export const buildFormsBucket = async (
  eventId: string,
  paging?: ViewResourcePaging,
): Promise<EventViewResourceBucket<EventViewFormItem>> => {
  const { skip, limit } = resolvePaging(paging);
  const [forms, total] = await Promise.all([
    formRepo.findForms({ eventId, skip, limit }),
    formRepo.countForms({ eventId }),
  ]);

  return {
    items: (forms as any[]).map((f) => ({
      id: String(f._id),
      title: f.title,
      description: f.description ?? null,
      formSnapshotUrl: withFormSnapshotUrl(f).formSnapshotUrl,
    })),
    total,
  };
};

/**
 * Avaliação não tem nome próprio: o rótulo é o formulário avaliado e o avatar
 * é o do projeto. Nomes resolvidos em lote (2 queries), não por item.
 */
export const buildEvaluationsBucket = async (
  eventId: string,
  paging?: ViewResourcePaging,
): Promise<EventViewResourceBucket<EventViewEvaluationItem>> => {
  const { skip, limit } = resolvePaging(paging);
  const { items, total } = await EvaluationsRepository.findEventEvaluationsForSummary(eventId, limit, skip);

  const uniqueIds = (pick: (row: (typeof items)[number]) => unknown) =>
    Array.from(new Set(items.map(pick).filter(Boolean).map(String)));

  const [projects, forms] = items.length
    ? await Promise.all([
        ProjectModel.find({ _id: { $in: uniqueIds((r) => r.projectId) } })
          .select("name image")
          .lean()
          .exec(),
        FormModel.find({ _id: { $in: uniqueIds((r) => r.formId) } })
          .select("title")
          .lean()
          .exec(),
      ])
    : [[], []];

  const projectsById = new Map(projects.map((p: any) => [String(p._id), p]));
  const formTitlesById = new Map(forms.map((f: any) => [String(f._id), f.title as string]));

  return {
    items: items.map((e) => {
      const project: any = projectsById.get(String(e.projectId));
      return {
        id: String(e._id),
        title: formTitlesById.get(String(e.formId)) ?? "Avaliação",
        projectName: project?.name ?? null,
        projectAvatarUrl: project?.image?.url ?? null,
        finalGrade: e.finalGrade ?? null,
        status: e.status,
      };
    }),
    total,
  };
};

/** Só relatórios persistidos (a biblioteca do evento) — os efêmeros não são "recurso" do evento. */
export const buildReportsBucket = async (
  eventId: string,
  paging?: ViewResourcePaging,
): Promise<EventViewResourceBucket<EventViewReportItem>> => {
  const { page, limit } = resolvePaging(paging);
  const { items, total } = await reportRepo.findReportsPaged({
    eventId,
    persistedOnly: true,
    sort: "date_desc",
    page,
    limit,
  });

  return {
    items: items.map((r: any) => ({
      id: String(r._id),
      title: r.title,
      type: r.type,
      format: r.format,
      status: r.status,
      fileSizeKb: r.fileSizeKb ?? null,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : undefined,
      eventName: r.eventName ?? null,
      autoGenerated: r.autoGenerated ?? false,
    })),
    total,
  };
};
