import * as userRepo from "@domains/users/repositories/user.repository";
import { AcademicEvent } from "@app-types/features/event/event.types";
import { checkEventPermission } from "../helpers/checkEventPermission.helper";
import { ProjectService } from "@domains/projects/services/project.service";
import { DisciplineService } from "@domains/disciplines/services/discipline.service";
import { FormService } from "@domains/forms/services/form.service";
import { Project } from "@app-types/features/project/project.types";
import { Discipline } from "@app-types/features/discipline/discipline.types";
import { Form } from "@app-types/features/form/form.types";
import { EvaluationListItem } from "@app-types/features/evaluation/evaluation.types";
import { ReportItem } from "@app-types/features/report/report.types";
import { listEventEvaluationsForManagementService } from "@domains/evaluations/services/evaluation.service";
import { listEventReportsForOverviewService } from "@domains/reports/services/reportStatus.service";
import type { ReportListSort } from "@domains/reports/constants/reportList.constants";
import { countDisciplinesForResourceOverviewSummary, countDisciplinesForResourceOverviewSummary2, countEvaluationsForResourceOverviewSummary, countEvaluationsForResourceOverviewSummary2, countFormsForResourceOverviewSummary, countFormsForResourceOverviewSummary2, countProjectsForResourceOverviewSummary, countProjectsForResourceOverviewSummary2, countReportsForResourceOverviewSummary, countReportsForResourceOverviewSummary2 } from "../repositories/eventResourceOverview.repository";

export type OverviewResourceKind = "project" | "discipline" | "form" | "evaluation" | "report";

const BASE_KINDS: OverviewResourceKind[] = ["project", "discipline", "form"];

/** Avaliações e relatórios só aparecem para quem pode geri-los (mesma régua das páginas próprias de cada um). */
export interface OverviewAccess {
  evaluations: boolean;
  reports: boolean;
}

/** Avaliações e relatórios entram na Visão Geral só para quem tem a permissão da página deles (admin sempre). */
export const resolveOverviewAccessService = async (event: AcademicEvent, uid: string): Promise<OverviewAccess> => {
  const user = await userRepo.findUserByUid(uid);
  const isAdmin = user?.role === "administrador";
  return {
    evaluations: isAdmin || checkEventPermission(event, uid, "canManageEvaluations"),
    reports: isAdmin || checkEventPermission(event, uid, "canGenerateReports"),
  };
};

export const resolveOverviewKinds = (access: OverviewAccess): OverviewResourceKind[] => [
  ...BASE_KINDS,
  ...(access.evaluations ? (["evaluation"] as const) : []),
  ...(access.reports ? (["report"] as const) : []),
];

type UnifiedResourceItem =
  | { kind: "project"; item: Project }
  | { kind: "discipline"; item: Discipline }
  | { kind: "form"; item: Form }
  | { kind: "evaluation"; item: EvaluationListItem }
  | { kind: "report"; item: ReportItem };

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
  // Avaliações são ordenadas em memória (ver loadEvaluations); relatório usa o vocabulário próprio do repositório.
  evaluation: { recent: "recent", nameAsc: "nameAsc", nameDesc: "nameDesc" },
  report: { recent: "date_desc", nameAsc: "name_asc", nameDesc: "name_desc" },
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
 * barata já usada em needsAttention/linkageGaps (ver comentários
 * correlatos em computeProjectAttentionMessages.helper.ts, no frontend).
 */
const getMergeKey = (entry: UnifiedResourceItem, canonicalSort: string): string | number => {
  const item: any = entry.item;
  if (canonicalSort === "nameAsc" || canonicalSort === "nameDesc") {
    const name = entry.kind === "form" || entry.kind === "report" ? item.title : entry.kind === "evaluation" ? item.projectName : item.name;
    return String(name ?? "").toLowerCase();
  }
  const date = entry.kind === "form" ? item.updatedAt : entry.kind === "evaluation" ? evaluationMoment(item) : item.createdAt;
  return new Date(date).getTime();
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
  /** Tipos que o solicitante pode ver (ver `resolveOverviewKinds`); o resto vem vazio. */
  allowedKinds: OverviewResourceKind[];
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

/** Teto de avaliações carregadas por consulta — busca/ordenação delas é em memória (a listagem não tem índice por nome de projeto/avaliador). */
const EVALUATION_SCAN_LIMIT = 500;

/** "Quando" da avaliação na lista: o envio, nas concluídas; senão o último toque. */
const evaluationMoment = (item: EvaluationListItem): string | Date =>
  ((item.status === "completed" ? (item as any).submittedAt : null) ?? (item as any).updatedAt ?? (item as any).createdAt ?? new Date(0)) as string | Date;

const loadEvaluations = async (eventId: string, search: string | undefined, canonicalSort: string): Promise<EvaluationListItem[]> => {
  const { items } = await listEventEvaluationsForManagementService({ eventId, page: 1, limit: EVALUATION_SCAN_LIMIT });
  const term = search?.trim().toLowerCase();
  const filtered = term
    ? items.filter((item) => [item.projectName, item.evaluatorName, item.formTitle].some((value) => value?.toLowerCase().includes(term)))
    : items;
  return [...filtered].sort((a, b) => {
    if (canonicalSort === "nameAsc" || canonicalSort === "nameDesc") {
      const cmp = String(a.projectName ?? "").localeCompare(String(b.projectName ?? ""), "pt-BR", { sensitivity: "base" });
      return canonicalSort === "nameDesc" ? -cmp : cmp;
    }
    return new Date(evaluationMoment(b)).getTime() - new Date(evaluationMoment(a)).getTime();
  });
};

const listSingleKind = async (
  kind: OverviewResourceKind,
  opts: { eventId: string; search?: string; status?: string | null; sort?: string | null; page: number; limit: number },
): Promise<{ items: UnifiedResourceItem[]; total: number }> => {
  const domainSort = opts.sort ? toDomainSort(kind, opts.sort) : null;

  if (kind === "evaluation") {
    const all = await loadEvaluations(opts.eventId, opts.search, opts.sort ?? "recent");
    const skip = (opts.page - 1) * opts.limit;
    return { items: all.slice(skip, skip + opts.limit).map((item) => ({ kind: "evaluation" as const, item })), total: all.length };
  }

  if (kind === "report") {
    const result = await listEventReportsForOverviewService({
      eventId: opts.eventId,
      search: opts.search,
      sort: (domainSort ?? "date_desc") as ReportListSort,
      page: opts.page,
      limit: opts.limit,
    });
    return { items: result.items.map((item) => ({ kind: "report" as const, item })), total: result.total };
  }

  if (kind === "project") {
    const result = await ProjectService.listProjectsService({
      eventId: opts.eventId,
      search: opts.search,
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
 * projetos, disciplinas, formulários, avaliações e relatórios de um evento
 * (os dois últimos só para quem os pode gerir — `allowedKinds`).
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
    if (!opts.allowedKinds.includes(opts.kind)) return { items: [], total: 0, page, limit, totalPages: 0 };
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
    opts.allowedKinds.map((kind) =>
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
  composition: { project: number; discipline: number; form: number; evaluation: number; report: number };
  linkageGaps: LinkageGapSummaryItem[];
  attentionItems: ResourceAttentionSummaryItem[];
};

/** Cap de itens buscados por domínio pras aproximações "em atenção"/"vínculos incompletos" — mesma filosofia já usada em useProjectAttentionItems (frontend). */
const GAP_SCAN_LIMIT = 100;

/**
 * Payload único pros cards da sidebar + stats grid da Visão Geral. Reaproveita
 * sinais que já existem nos domínios (nenhum critério novo é inventado):
 * - "projeto em atenção" = `needsAttention` de Project (sem vínculo, form vinculado não publicado ou
 *   vínculo restrito sem avaliador — ver getProjectAttentionReasons); vínculo incompleto = só "sem vínculo".
 * - "form em atenção" = `needsAttention` de Form (publicado sem seção ou rascunho sem projeto — ver
 *   getFormAttentionReasons).
 * - "disciplina sem projeto" = `linkage: "unlinked"` de Discipline (já
 *   existe como filtro real da listagem de disciplinas).
 * - "form sem projeto" = não há filtro pronto pra isso — aproximação: busca
 *   uma janela de formulários do evento e filtra em memória por
 *   `projects.length === 0` (`projects[]` já vem hidratado pelo backend).
 * - "pendingReview" reaproveita a MESMA contagem de itens em atenção — não
 *   existe conceito de "revisão" separado hoje nos domínios.
 */
export const getResourceOverviewSummaryService = async (eventId: string, access: OverviewAccess): Promise<ResourceOverviewSummary> => {
  const cutoff = START_OF_LAST_7_DAYS();
  const baseFilter = { eventId, isDeleted: false };
  const evaluationFilter = { eventId };
  const reportFilter = { eventId, status: "persisted", isDeleted: { $ne: true } };
  const zero = Promise.resolve(0);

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
    evaluationTotal,
    evaluationUpdatedThisWeek,
    reportTotal,
    reportUpdatedThisWeek,
    overdueEvaluations,
  ] = await Promise.all([
    countProjectsForResourceOverviewSummary(baseFilter),
    countDisciplinesForResourceOverviewSummary(baseFilter),
    countFormsForResourceOverviewSummary(baseFilter),
    countProjectsForResourceOverviewSummary2(baseFilter, cutoff),
    countDisciplinesForResourceOverviewSummary2(baseFilter, cutoff),
    countFormsForResourceOverviewSummary2(baseFilter, cutoff),
    ProjectService.listProjectsService({ eventId, needsAttention: true, page: 1, limit: GAP_SCAN_LIMIT }),
    FormService.listFormsService({ eventId, type: "event", needsAttention: true, page: 1, limit: GAP_SCAN_LIMIT }),
    DisciplineService.listDisciplinesService({ eventId, linkage: "unlinked", page: 1, limit: GAP_SCAN_LIMIT }),
    FormService.listFormsService({ eventId, page: 1, limit: GAP_SCAN_LIMIT }),
    access.evaluations ? countEvaluationsForResourceOverviewSummary(evaluationFilter) : zero,
    access.evaluations ? countEvaluationsForResourceOverviewSummary2(evaluationFilter, cutoff) : zero,
    access.reports ? countReportsForResourceOverviewSummary(reportFilter) : zero,
    access.reports ? countReportsForResourceOverviewSummary2(reportFilter, cutoff) : zero,
    access.evaluations ? loadEvaluations(eventId, undefined, "recent") : Promise.resolve([] as EvaluationListItem[]),
  ]);

  const unlinkedForms = formsWindow.items.filter((f: any) => !f.projects || f.projects.length === 0);

  const linkageGaps: LinkageGapSummaryItem[] = [
    ...unlinkedDisciplines.items.map((d: Discipline) => ({
      id: d.id,
      kind: "discipline" as const,
      name: d.name,
      reason: "Nenhum projeto vinculado a esta disciplina.",
    })),
    ...attentionProjects.items
      .filter((p: Project) => p.attentionReasons?.some((r) => r.code === "no-form"))
      .map((p: Project) => ({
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
      description: p.attentionReasons?.[0]?.message ?? "Projeto com pendências.",
      severity: "warning" as const,
      avatarUrl: (p as any).image?.url ?? null,
    })),
    ...attentionForms.items.map((f: any) => ({
      id: f.id,
      kind: "form" as const,
      title: f.title,
      description: f.attentionReasons?.[0]?.message ?? "Formulário com pendências.",
      // Publicado sem seção quebra a avaliação; rascunho solto é só aviso
      severity: f.attentionReasons?.some((r: { code: string }) => r.code === "no-sections")
        ? ("danger" as const)
        : ("warning" as const),
      avatarUrl: null,
    })),
    // Avaliação atrasada = o prazo da sessão passou sem o avaliador iniciar (status derivado `overdue`, fora as descartadas).
    ...overdueEvaluations
      .filter((e) => e.status === "overdue" && !e.discarded)
      .slice(0, GAP_SCAN_LIMIT)
      .map((e) => ({
        id: e.id,
        kind: "evaluation" as const,
        title: `${e.projectName ?? "Projeto removido"} — ${e.evaluatorName ?? "Avaliador"}`,
        description: "Prazo da sessão encerrado sem o avaliador iniciar.",
        severity: "warning" as const,
        avatarUrl: e.projectImageUrl ?? null,
      })),
  ];

  const kinds = resolveOverviewKinds(access);

  return {
    stats: {
      totalResources: projectTotal + disciplineTotal + formTotal + evaluationTotal + reportTotal,
      pendingReview: attentionItems.length,
      updatedThisWeek: projectUpdatedThisWeek + disciplineUpdatedThisWeek + formUpdatedThisWeek + evaluationUpdatedThisWeek + reportUpdatedThisWeek,
      resourceTypesCount: kinds.length,
    },
    composition: { project: projectTotal, discipline: disciplineTotal, form: formTotal, evaluation: evaluationTotal, report: reportTotal },
    linkageGaps,
    attentionItems,
  };
};
