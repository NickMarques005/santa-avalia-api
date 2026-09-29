import { ProjectModel } from "@domains/projects/models/project.model";
import { DisciplineModel } from "@domains/discipline/models/discipline.model";
import { FormModel } from "@domains/forms/models/form.model";
import { ProjectService } from "@domains/projects/services/project.service";
import { DisciplineService } from "@domains/discipline/services/discipline.services";
import { FormService } from "@domains/forms/services/form.services";
import { Project } from "@app-types/features/project/project.types";
import { Discipline } from "@app-types/features/discipline/discipline.types";
import { Form } from "@app-types/features/form/form.types";

export type OverviewResourceKind = "project" | "discipline" | "form";

const RESOURCE_KINDS: OverviewResourceKind[] = ["project", "discipline", "form"];

type UnifiedResourceItem =
  | { kind: "project"; item: Project }
  | { kind: "discipline"; item: Discipline }
  | { kind: "form"; item: Form };

/**
 * Sort canônico exposto por `GET /events/:eventId/resources` ("recent" /
 * "nameAsc" / "nameDesc") — traduzido pro vocabulário de sort que cada
 * domínio já aceita (não é o mesmo em todo lugar: Project usa "recent" pra
 * createdAt desc, Form usa "recent" pra updatedAt desc, Discipline não tem
 * "recent" — usa "dateDesc"). "nameAsc"/"nameDesc" são idênticos nos três.
 */
const CANONICAL_SORT_BY_KIND: Record<OverviewResourceKind, Record<string, string>> = {
  project: { recent: "recent", nameAsc: "nameAsc", nameDesc: "nameDesc" },
  discipline: { recent: "dateDesc", nameAsc: "nameAsc", nameDesc: "nameDesc" },
  form: { recent: "recent", nameAsc: "nameAsc", nameDesc: "nameDesc" },
};

const toDomainSort = (kind: OverviewResourceKind, canonicalSort: string): string | null =>
  CANONICAL_SORT_BY_KIND[kind][canonicalSort] ?? null;

/**
 * Campo usado pra reordenar o array já combinado dos 3 domínios ("merge" da
 * janela paginada de cada um). Pra "nameAsc"/"nameDesc" é exato (os três já
 * vêm ordenados pelo mesmo critério - name/name/title). Pra "recent" é uma
 * aproximação: cada domínio pagina pelo SEU próprio sentido de "recente"
 * (Project/Discipline = createdAt, Form = updatedAt) — na borda da página,
 * um form editado há pouco mas criado há muito pode entrar antes de um
 * projeto/disciplina mais "createdAt-recente" do que ele deveria. Aceitável:
 * volume de recursos por evento é baixo, e é a mesma filosofia de aproximação
 * barata já usada em needsAttention/linkageGaps (ver PROGRESS/comentários
 * correlatos em computeProjectAttentionMessages.helper.ts, no frontend).
 */
const getMergeKey = (entry: UnifiedResourceItem, canonicalSort: string): string | number => {
  const item: any = entry.item;
  if (canonicalSort === "nameAsc" || canonicalSort === "nameDesc") {
    return String(entry.kind === "form" ? item.title : item.name).toLowerCase();
  }
  return new Date(entry.kind === "form" ? item.updatedAt : item.createdAt).getTime();
};

const compareMergeKeys = (a: UnifiedResourceItem, b: UnifiedResourceItem, canonicalSort: string): number => {
  const ka = getMergeKey(a, canonicalSort);
  const kb = getMergeKey(b, canonicalSort);
  if (typeof ka === "string" && typeof kb === "string") {
    const cmp = ka.localeCompare(kb);
    return canonicalSort === "nameDesc" ? -cmp : cmp;
  }
  // "recent" (numérico, timestamp) — sempre desc (mais recente primeiro).
  return (kb as number) - (ka as number);
};

type ListUnifiedResourcesOpts = {
  eventId: string;
  kind?: OverviewResourceKind | "all";
  search?: string;
  status?: string | null;
  sort?: string | null;
  page?: number;
  limit?: number;
};

type ListUnifiedResourcesResult = {
  items: UnifiedResourceItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

const listSingleKind = async (
  kind: OverviewResourceKind,
  opts: { eventId: string; search?: string; status?: string | null; sort?: string | null; page: number; limit: number },
): Promise<{ items: UnifiedResourceItem[]; total: number }> => {
  const domainSort = opts.sort ? toDomainSort(kind, opts.sort) : null;

  if (kind === "project") {
    const result = await ProjectService.listProjectsService({
      eventId: opts.eventId,
      search: opts.search,
      status: opts.status,
      sort: domainSort,
      page: opts.page,
      limit: opts.limit,
    });
    return { items: result.items.map((item) => ({ kind: "project" as const, item })), total: result.total };
  }

  if (kind === "discipline") {
    const result = await DisciplineService.listDisciplinesService({
      eventId: opts.eventId,
      search: opts.search,
      sort: domainSort ?? undefined,
      page: opts.page,
      limit: opts.limit,
    });
    return { items: result.items.map((item) => ({ kind: "discipline" as const, item })), total: result.total };
  }

  const result = await FormService.listFormsService({
    eventId: opts.eventId,
    search: opts.search,
    status: opts.status,
    sort: domainSort,
    page: opts.page,
    limit: opts.limit,
  });
  return { items: result.items.map((item) => ({ kind: "form" as const, item })), total: result.total };
};

/**
 * Listagem paginada unificada (Visão Geral) — busca/filtra/ordena entre
 * projetos, disciplinas e formulários de um evento. Avaliação/relatório
 * ficam de fora (fora de escopo, ver plano da sessão).
 *
 * `kind` único: delega direto pro `findXPaged` do domínio, sem custo extra.
 * `kind: "all"`: busca uma janela [0, page*limit) de CADA domínio (mesmo
 * custo de uma página funda, não N+1), junta, reordena pela chave comum
 * (ver `getMergeKey`) e corta a página pedida — sem `$unionWith`/agregação
 * Mongo nova, só reaproveitando os `list*Service` que já existem.
 */
export const listUnifiedResourcesService = async (
  opts: ListUnifiedResourcesOpts,
): Promise<ListUnifiedResourcesResult> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 25));
  const canonicalSort = opts.sort ?? "recent";

  if (opts.kind && opts.kind !== "all") {
    const { items, total } = await listSingleKind(opts.kind, {
      eventId: opts.eventId,
      search: opts.search,
      status: opts.status,
      sort: canonicalSort,
      page,
      limit,
    });
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  const windowSize = page * limit;
  const windows = await Promise.all(
    RESOURCE_KINDS.map((kind) =>
      listSingleKind(kind, { eventId: opts.eventId, search: opts.search, sort: canonicalSort, page: 1, limit: windowSize }),
    ),
  );

  const merged = windows.flatMap((w) => w.items).sort((a, b) => compareMergeKeys(a, b, canonicalSort));
  const total = windows.reduce((sum, w) => sum + w.total, 0);
  const skip = (page - 1) * limit;
  const items = merged.slice(skip, skip + limit);

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

const START_OF_LAST_7_DAYS = () => new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

export type ResourceAttentionSummaryItem = {
  id: string;
  kind: OverviewResourceKind;
  title: string;
  description: string;
  severity: "warning" | "danger";
  avatarUrl?: string | null;
};

export type LinkageGapSummaryItem = {
  id: string;
  kind: OverviewResourceKind;
  name: string;
  reason: string;
};

export type ResourceOverviewSummary = {
  stats: {
    totalResources: number;
    pendingReview: number;
    updatedThisWeek: number;
    resourceTypesCount: number;
  };
  composition: { project: number; discipline: number; form: number };
  linkageGaps: LinkageGapSummaryItem[];
  attentionItems: ResourceAttentionSummaryItem[];
};

/** Cap de itens buscados por domínio pras aproximações "em atenção"/"vínculos incompletos" — mesma filosofia já usada em useProjectAttentionItems (frontend). */
const GAP_SCAN_LIMIT = 100;

/**
 * Payload único pros cards da sidebar + stats grid da Visão Geral. Reaproveita
 * sinais que já existem nos domínios (nenhum critério novo é inventado):
 * - "projeto em atenção" = `needsAttention` de Project (não publicado + sem
 *   FormAssignment) — o mesmo critério que bloqueia a publicação.
 * - "form em atenção" = `needsAttention` de Form (publicado + 0 seções).
 * - "disciplina sem projeto" = `linkage: "unlinked"` de Discipline (já
 *   existe como filtro real da listagem de disciplinas).
 * - "form sem projeto" = não há filtro pronto pra isso — aproximação: busca
 *   uma janela de formulários do evento e filtra em memória por
 *   `projects.length === 0` (`projects[]` já vem hidratado pelo backend).
 * - "pendingReview" reaproveita a MESMA contagem de itens em atenção — não
 *   existe conceito de "revisão" separado hoje nos domínios.
 */
export const getResourceOverviewSummaryService = async (eventId: string): Promise<ResourceOverviewSummary> => {
  const cutoff = START_OF_LAST_7_DAYS();
  const baseFilter = { eventId, isDeleted: false };

  const [
    projectTotal,
    disciplineTotal,
    formTotal,
    projectUpdatedThisWeek,
    disciplineUpdatedThisWeek,
    formUpdatedThisWeek,
    attentionProjects,
    attentionForms,
    unlinkedDisciplines,
    formsWindow,
  ] = await Promise.all([
    ProjectModel.countDocuments(baseFilter),
    DisciplineModel.countDocuments(baseFilter),
    FormModel.countDocuments(baseFilter),
    ProjectModel.countDocuments({ ...baseFilter, updatedAt: { $gte: cutoff } }),
    DisciplineModel.countDocuments({ ...baseFilter, updatedAt: { $gte: cutoff } }),
    FormModel.countDocuments({ ...baseFilter, updatedAt: { $gte: cutoff } }),
    ProjectService.listProjectsService({ eventId, needsAttention: true, page: 1, limit: GAP_SCAN_LIMIT }),
    FormService.listFormsService({ eventId, needsAttention: true, page: 1, limit: GAP_SCAN_LIMIT }),
    DisciplineService.listDisciplinesService({ eventId, linkage: "unlinked", page: 1, limit: GAP_SCAN_LIMIT }),
    FormService.listFormsService({ eventId, page: 1, limit: GAP_SCAN_LIMIT }),
  ]);

  const unlinkedForms = formsWindow.items.filter((f: any) => !f.projects || f.projects.length === 0);

  const linkageGaps: LinkageGapSummaryItem[] = [
    ...unlinkedDisciplines.items.map((d: Discipline) => ({
      id: d.id,
      kind: "discipline" as const,
      name: d.name,
      reason: "Nenhum projeto vinculado a esta disciplina.",
    })),
    ...attentionProjects.items.map((p: Project) => ({
      id: p.id,
      kind: "project" as const,
      name: p.name,
      reason: "Nenhum formulário de avaliação vinculado.",
    })),
    ...unlinkedForms.map((f: any) => ({
      id: f.id,
      kind: "form" as const,
      name: f.title,
      reason: "Não vinculado a nenhum projeto.",
    })),
  ];

  const attentionItems: ResourceAttentionSummaryItem[] = [
    ...attentionProjects.items.map((p: Project) => ({
      id: p.id,
      kind: "project" as const,
      title: p.name,
      description: "Não publicado e sem formulário de avaliação vinculado.",
      severity: "warning" as const,
      avatarUrl: (p as any).image?.url ?? null,
    })),
    ...attentionForms.items.map((f: any) => ({
      id: f.id,
      kind: "form" as const,
      title: f.title,
      description: "Publicado sem nenhuma seção.",
      severity: "danger" as const,
      avatarUrl: null,
    })),
  ];

  return {
    stats: {
      totalResources: projectTotal + disciplineTotal + formTotal,
      pendingReview: attentionItems.length,
      updatedThisWeek: projectUpdatedThisWeek + disciplineUpdatedThisWeek + formUpdatedThisWeek,
      resourceTypesCount: RESOURCE_KINDS.length,
    },
    composition: { project: projectTotal, discipline: disciplineTotal, form: formTotal },
    linkageGaps,
    attentionItems,
  };
};
