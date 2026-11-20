import type { MyEvaluationsSection, MyEvaluationsSectionItem } from "../dtos/myEvaluationsSection.dto";

/** Quantos itens a fila / agenda / respostas recentes mostram. */
export const SECTION_ITEMS_LIMIT = 3;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Avaliação já resolvida (nome, janela, status efetivo) — a entrada da função pura. */
export interface MyEvaluationsSectionRow extends Omit<MyEvaluationsSectionItem, "submittedAt"> {
  projectId: string;
  eventStatus: string | null;
  // Evento arquivado bloqueia responder (getEvaluationEventBlock) mesmo em andamento — não é pendente.
  eventArchived: boolean;
  locked: boolean;
  updatedAt: string;
}

// ISO sem valor vai pro fim; ISO é ordenável como string.
// Ordem da fila "agora": retomar o que já começou, depois as atrasadas, depois as disponíveis.
const LIVE_RANK: Record<string, number> = { in_progress: 0, overdue: 1, available: 2 };

const byIsoAsc = (a: string | null, b: string | null) => (a ?? "￿").localeCompare(b ?? "￿");

const toItem = (row: MyEvaluationsSectionRow): MyEvaluationsSectionItem => {
  const { projectId: _projectId, eventStatus: _eventStatus, eventArchived: _eventArchived, locked: _locked, updatedAt, ...item } = row;
  return { ...item, submittedAt: row.status === "completed" ? updatedAt : null };
};

const distinct = (values: string[]) => new Set(values).size;

/**
 * Decide o estado da seção e monta o conteúdo. Pendente = ainda não concluída, não bloqueada pelo organizador, em evento
 * não arquivado que ainda vai acontecer/acontece (`upcoming`/`in_progress`):
 * - live: em andamento, disponível (janela aberta) ou ATRASADA (`overdue`: sessão já terminou, ainda respondível) em
 *   evento em andamento;
 * - upcoming: agendada cuja janela ainda não abriu, ou qualquer não iniciada em evento que ainda não começou (sem
 *   restrição de sessão ela já sai "disponível", mas só abre quando o evento começar);
 * - done: nada aberto nem por vir — é "tudo em dia", não "tudo concluído" (perdidas/bloqueadas também caem aqui);
 * - empty: nenhuma avaliação de evento.
 */
export const buildMyEvaluationsSection = (rows: MyEvaluationsSectionRow[], now: Date = new Date()): MyEvaluationsSection => {
  const nowIso = now.toISOString();
  const pending = rows.filter((r) => !r.locked && !r.eventArchived && (r.eventStatus === "upcoming" || r.eventStatus === "in_progress"));

  const live = pending
    .filter((r) => r.eventStatus === "in_progress" && r.status in LIVE_RANK)
    .sort((a, b) => LIVE_RANK[a.status] - LIVE_RANK[b.status] || byIsoAsc(a.deadlineAt, b.deadlineAt));
  const upcoming = pending
    .filter(
      (r) =>
        (r.status === "scheduled" && !(r.endsAt && r.endsAt < nowIso)) ||
        (r.eventStatus === "upcoming" && (r.status === "available" || r.status === "in_progress")),
    )
    .sort((a, b) => byIsoAsc(a.startsAt, b.startsAt));
  const completed = rows.filter((r) => r.status === "completed").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const state = live.length ? "live" : upcoming.length ? "upcoming" : rows.length ? "done" : "empty";
  const mainRow = state === "live" ? live[0] : state === "upcoming" ? upcoming[0] : null;
  const rowsOfState = {
    live: [...live.slice(1), ...upcoming],
    upcoming,
    done: completed,
    empty: [],
  }[state];

  const inMainEvent = mainRow ? rows.filter((r) => r.eventId === mainRow.eventId) : [];
  const weekLimit = new Date(now.getTime() + WEEK_MS).toISOString();
  const last = completed[0];
  const lastEventRow = [...rows].sort(
    // Fim vigente mais recente primeiro (sem data vai pro fim); empate → atividade mais recente.
    (a, b) => (b.deadlineAt ?? "").localeCompare(a.deadlineAt ?? "") || b.updatedAt.localeCompare(a.updatedAt),
  )[0];
  const inLastEvent = lastEventRow ? rows.filter((r) => r.eventId === lastEventRow.eventId) : [];
  const lastEventCompleted = inLastEvent.filter((r) => r.status === "completed").length;

  return {
    state,
    counts: { total: rows.length, completed: completed.length },
    main: mainRow ? toItem(mainRow) : null,
    items: rowsOfState.slice(0, SECTION_ITEMS_LIMIT).map(toItem),
    kpis: {
      openNowCount: live.length,
      nextDeadlineAt: live.map((r) => r.deadlineAt).filter((d): d is string => !!d).sort(byIsoAsc)[0] ?? null,
      mainEventProgress: mainRow ? { completed: inMainEvent.filter((r) => r.status === "completed").length, total: inMainEvent.length } : null,
      next7dCount: upcoming.filter((r) => r.startsAt && r.startsAt <= weekLimit).length,
      upcomingProjectsCount: distinct(upcoming.map((r) => r.projectId)),
      completedProjectsCount: distinct(completed.map((r) => r.projectId)),
      completedEventsCount: distinct(completed.map((r) => r.eventId)),
      lastSubmitted: last ? { at: last.updatedAt, projectName: last.projectName, eventName: last.eventName } : null,
      lastEvent: lastEventRow
        ? {
            eventId: lastEventRow.eventId,
            eventName: lastEventRow.eventName,
            completed: lastEventCompleted,
            total: inLastEvent.length,
            missed: inLastEvent.length - lastEventCompleted,
          }
        : null,
    },
  };
};
