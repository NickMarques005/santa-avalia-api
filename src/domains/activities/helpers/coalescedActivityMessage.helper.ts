import { ActivityActor, EventActivityKind } from "@app-types/features/activity/activity.types";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

/**
 * Kinds incrementais/contínuos (autosave) sujeitos à coalescência de sessão
 * (RDN "Coalescência de Atividades de Edição Contínua"). Kinds discretos
 * (form-created, form-submitted, evaluation-published, etc.) nunca entram
 * aqui — continuam 1 linha por ocorrência.
 */
export const COALESCABLE_ACTIVITY_KINDS: ReadonlySet<EventActivityKind> = new Set<EventActivityKind>([
  "form-updated",
  "form-builder-updated",
  "event-settings-updated",
]);

type MessageCtx = {
  label: string;
  actorName: string;
  count: number;
  contributorsLabel: string;
};

type MessageTemplate = {
  open: (ctx: MessageCtx) => string;
  closed: (ctx: MessageCtx) => string;
};

const pluralize = (count: number, singular: string, plural: string): string => (count === 1 ? singular : plural);

const TEMPLATES: Partial<Record<EventActivityKind, MessageTemplate>> = {
  "form-updated": {
    open: ({ label, actorName }) => `Formulário ${bold(label)} está sendo editado por ${bold(actorName)}.`,
    closed: ({ label, count, contributorsLabel }) =>
      `Formulário ${bold(label)} foi atualizado (${count} ${pluralize(count, "edição", "edições")}) por ${contributorsLabel}.`,
  },
  "form-builder-updated": {
    open: ({ label, actorName }) => `Formulário ${bold(label)} está sendo editado por ${bold(actorName)}.`,
    closed: ({ label, count, contributorsLabel }) =>
      `Formulário ${bold(label)} foi atualizado (${count} ${pluralize(count, "edição", "edições")}) por ${contributorsLabel}.`,
  },
  "event-settings-updated": {
    open: ({ label, actorName }) => `As configurações do evento ${bold(label)} estão sendo editadas por ${bold(actorName)}.`,
    closed: ({ label, count, contributorsLabel }) =>
      `As configurações do evento ${bold(label)} foram atualizadas (${count} ${pluralize(count, "vez", "vezes")}) por ${contributorsLabel}.`,
  },
};

const contributorsToLabel = (contributors: ActivityActor[] | undefined, fallback?: ActivityActor): string => {
  const source = contributors && contributors.length > 0 ? contributors : fallback ? [fallback] : [];
  const names = source.map((c) => bold(c.name));
  if (names.length === 0) return "alguém";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} e ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
};

/**
 * Resolve a mensagem final de exibição de uma EventActivity. Para kinds
 * coalescíveis, a mensagem NUNCA vem do texto congelado no write — é
 * recalculada aqui comparando `sessionExpiresAt` contra `now`: sessão aberta
 * ("está sendo editado por X"), sessão fechada ("foi atualizado (N edições)
 * por X e Y"). Sem job de fechamento — o "fechamento" é só essa leitura
 * encontrando `sessionExpiresAt` no passado. Demais kinds retornam
 * `doc.message` como gravado (sem sessão, 1 linha por evento).
 */
export const resolveActivityMessage = (doc: {
  kind: EventActivityKind;
  message: string;
  entity?: { label?: string | null };
  actor?: ActivityActor;
  contributors?: ActivityActor[];
  occurrenceCount?: number;
  sessionExpiresAt?: Date | null;
}): string => {
  const template = TEMPLATES[doc.kind];
  if (!template || !doc.sessionExpiresAt) return doc.message;

  const label = doc.entity?.label ?? "";
  const count = doc.occurrenceCount ?? 1;
  const isOpen = doc.sessionExpiresAt.getTime() > Date.now();

  if (isOpen) {
    return template.open({ label, actorName: doc.actor?.name ?? "alguém", count, contributorsLabel: "" });
  }

  return template.closed({
    label,
    actorName: doc.actor?.name ?? "alguém",
    count,
    contributorsLabel: contributorsToLabel(doc.contributors, doc.actor),
  });
};
