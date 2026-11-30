import { isEventFinished } from "@app-types/features/event/event.structure.types";
import { formatScheduleMoment } from "@domains/events/helpers/evaluatorScheduleWindow.helper";

/**
 * Regras puras da edição de vínculo (FormAssignment) com o projeto PUBLICADO. Princípio: o que já virou trabalho do
 * avaliador não se perde; agenda, modo de acesso e avaliadores seguem editáveis enquanto o evento não encerrou.
 * Estrutura (peso relativo, trocar form/projeto, criar/excluir vínculo) continua exigindo despublicar.
 */

export interface AssignmentEditEvent {
  name?: string | null;
  status?: string | null;
  isArchived?: boolean | null;
  period?: { startDate?: string | null; endDate?: string | null; timezone?: string | null } | null;
}

export interface AssignmentEvaluatorLike {
  userId: unknown;
  name: string;
  scheduledAt?: Date | string | null;
}

/** Evento que não aceita mais mexer em vínculo publicado (encerrado, cancelado ou arquivado). `null` = pode. */
export const getPublishedAssignmentEventBlock = (event: AssignmentEditEvent | null | undefined): string | null => {
  if (!event) return null;
  if (isEventFinished(event.status)) return "O evento foi encerrado — o vínculo não pode mais ser alterado.";
  if (event.status === "cancelled") return "O evento foi cancelado — o vínculo não pode mais ser alterado.";
  if (event.isArchived) return "Evento arquivado — desarquive para alterar o vínculo.";
  return null;
};

const toMs = (value: Date | string | null | undefined): number | null => {
  if (!value) return null;
  const ms = (value instanceof Date ? value : new Date(value)).getTime();
  return Number.isNaN(ms) ? null : ms;
};

export interface EvaluatorsDiff<T extends AssignmentEvaluatorLike> {
  added: T[];
  removed: T[];
  rescheduled: { evaluator: T; from: Date | null; to: Date | null }[];
}

/** Quem entrou, quem saiu e quem mudou de horário entre o vínculo atual e o enviado. */
export const diffAssignedEvaluators = <T extends AssignmentEvaluatorLike>(before: readonly T[], after: readonly T[]): EvaluatorsDiff<T> => {
  const beforeById = new Map(before.map((e) => [String(e.userId), e]));
  const afterById = new Map(after.map((e) => [String(e.userId), e]));

  const rescheduled: EvaluatorsDiff<T>["rescheduled"] = [];
  for (const [id, next] of afterById) {
    const prev = beforeById.get(id);
    if (!prev) continue;
    const from = toMs(prev.scheduledAt);
    const to = toMs(next.scheduledAt);
    if (from !== to) rescheduled.push({ evaluator: next, from: from === null ? null : new Date(from), to: to === null ? null : new Date(to) });
  }

  return {
    added: after.filter((e) => !beforeById.has(String(e.userId))),
    removed: before.filter((e) => !afterById.has(String(e.userId))),
    rescheduled,
  };
};

const ACCESS_MODE_LABEL = { restricted: "restrito", open: "aberto" } as const;

/** Frases curtas (pt-BR) do que mudou, para a activity do evento — vazio = nada que valha registrar além do genérico. */
export const describeAssignmentChanges = (opts: {
  diff: EvaluatorsDiff<AssignmentEvaluatorLike>;
  accessMode?: { from?: string | null; to?: string | null };
  restrictedToSessionPeriod?: { from?: boolean | null; to?: boolean | null };
  timezone?: string | null;
}): string[] => {
  const { diff, accessMode, restrictedToSessionPeriod } = opts;
  const zone = opts.timezone || undefined;
  const moment = (date: Date | null) => (date ? formatScheduleMoment(date, zone) : "sem horário");
  const parts: string[] = [];

  for (const e of diff.added) parts.push(`${e.name} foi adicionado(a) como avaliador(a)`);
  for (const e of diff.removed) parts.push(`${e.name} foi removido(a) dos avaliadores`);
  for (const r of diff.rescheduled) parts.push(`horário de ${r.evaluator.name}: ${moment(r.from)} → ${moment(r.to)}`);

  if (accessMode?.to && accessMode.to !== accessMode.from) {
    const label = (mode?: string | null) => ACCESS_MODE_LABEL[mode as keyof typeof ACCESS_MODE_LABEL] ?? "—";
    parts.push(`modo de acesso: ${label(accessMode.from)} → ${label(accessMode.to)}`);
  }
  if (restrictedToSessionPeriod && typeof restrictedToSessionPeriod.to === "boolean" && restrictedToSessionPeriod.to !== restrictedToSessionPeriod.from) {
    parts.push(restrictedToSessionPeriod.to ? "avaliação restrita ao horário da sessão" : "avaliação liberada fora do horário da sessão");
  }
  return parts;
};

export type AccessMode = "restricted" | "open";

export type AccessModeChange =
  | { kind: "unchanged" }
  | { kind: "skip"; reason: string }
  | { kind: "update"; accessMode: AccessMode; openEvaluatorsLimit?: number };

/**
 * Troca de modo de acesso de UM vínculo dentro do lote (`bulkUpdateAccessModeService`) — mesmas travas da edição
 * individual: projeto publicado com evento fechado não muda, e restrito sem avaliador só é barrado em projeto publicado
 * (em rascunho vira pendência "Em atenção"). Indo pra aberto acima do limite de vagas, o limite sobe até os avaliadores
 * atuais em vez de tirar alguém.
 */
export const resolveAccessModeChange = (
  assignment: { accessMode?: string | null; gradedEvaluators?: unknown[] | null; openEvaluatorsLimit?: number | null },
  target: AccessMode,
  ctx: { projectPublished: boolean; event?: AssignmentEditEvent | null },
): AccessModeChange => {
  if ((assignment.accessMode ?? "restricted") === target) return { kind: "unchanged" };

  if (ctx.projectPublished) {
    const eventBlock = getPublishedAssignmentEventBlock(ctx.event);
    if (eventBlock) return { kind: "skip", reason: eventBlock };
  }

  const evaluatorCount = assignment.gradedEvaluators?.length ?? 0;
  if (target === "restricted") {
    if (ctx.projectPublished && evaluatorCount === 0) {
      return { kind: "skip", reason: "Projeto publicado: vínculo restrito precisa de ao menos um avaliador." };
    }
    return { kind: "update", accessMode: target };
  }

  const limit = assignment.openEvaluatorsLimit ?? 10;
  return evaluatorCount > limit
    ? { kind: "update", accessMode: target, openEvaluatorsLimit: evaluatorCount }
    : { kind: "update", accessMode: target };
};
