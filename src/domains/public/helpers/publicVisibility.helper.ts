import {
  EVENT_FINISHED_STATUSES,
  EventStatus,
  EventVisibility,
} from "@app-types/features/event/event.structure.types";
import { EventDisplaySettings } from "@app-types/features/event/event.settings.types";

/**
 * Regras de visibilidade da área pública — ÚNICA fonte da verdade. Todo repository público
 * monta o filtro de evento por aqui; nada de repetir `isPublished`/`visibility` pelos services.
 *
 * Matriz (comentário em `event.structure.types.ts`):
 *              | listado (logado) | link direto | rota pública sem auth |
 * public       | sim               | sim          | sim                    |
 * internal     | sim               | sim          | não                    |
 * unlisted     | não               | sim          | sim, só por link       |
 * private      | não               | não          | não                    |
 */

/**
 * Rascunho e cancelado nunca aparecem publicamente. Para o público não existe a distinção interna
 * encerrado (`closed`) × concluído (`completed`): os dois aparecem como `completed` (evento terminado).
 */
export const PUBLIC_EVENT_STATUSES = ["upcoming", "in_progress", "completed"] as const;
export type PublicEventStatus = (typeof PUBLIC_EVENT_STATUSES)[number];

export const isPublicEventStatus = (status: string | null | undefined): status is PublicEventStatus =>
  !!status && (PUBLIC_EVENT_STATUSES as readonly string[]).includes(status);

/** Status interno → status público (`closed` e `completed` viram `completed`). */
export const toPublicEventStatus = (status: string): PublicEventStatus =>
  (status === "closed" ? "completed" : status) as PublicEventStatus;

/** Status público → valores reais gravados no evento (`completed` cobre `closed` e `completed`). */
const toStoredStatuses = (statuses: readonly PublicEventStatus[]): EventStatus[] =>
  statuses.flatMap((status): EventStatus[] => (status === "completed" ? EVENT_FINISHED_STATUSES : [status]));

/** Quem está pedindo: `authenticated` vem de `optionalAuthMiddleware` (cookie de sessão válido). */
export interface PublicViewer {
  authenticated: boolean;
  /** UID da sessão — só para reconhecer a gestão do evento (avaliações no detalhe do projeto). */
  uid?: string | null;
  /** E-mail da conta (claim da sessão). SÓ serve para reconhecer o AUTOR de um projeto (Fase 6) — nunca sai em resposta. */
  email?: string | null;
  /** E-mail verificado: sem isso o e-mail não vale como prova de autoria. */
  emailVerified?: boolean;
}

/** `list` = aparece em listagens/busca; `detail` = acesso direto por slug (inclui `unlisted`). */
export type PublicEventAccessMode = "list" | "detail";

export function resolveAllowedVisibilities(
  viewer: PublicViewer,
  mode: PublicEventAccessMode,
): EventVisibility[] {
  const listed: EventVisibility[] = viewer.authenticated ? ["public", "internal"] : ["public"];
  return mode === "detail" ? [...listed, "unlisted"] : listed;
}

export interface BuildPublicEventFilterInput {
  viewer: PublicViewer;
  mode: PublicEventAccessMode;
  /** Restringe a um subconjunto dos status públicos; valores fora deles são descartados. */
  statuses?: readonly EventStatus[];
}

/**
 * Filtro Mongo dos eventos que o visitante pode ver. Eventos fora da regra (rascunho, cancelado,
 * arquivado, apagado, `private`, `internal` para anônimo...) simplesmente não casam — o service
 * os trata como "não encontrado", sem revelar que existem.
 */
export function buildPublicEventFilter({
  viewer,
  mode,
  statuses,
}: BuildPublicEventFilterInput): Record<string, unknown> {
  const allowedStatuses = statuses
    ? statuses.filter(isPublicEventStatus)
    : [...PUBLIC_EVENT_STATUSES];

  return {
    isPublished: true,
    isDeleted: { $ne: true },
    isArchived: { $ne: true },
    status: { $in: toStoredStatuses(allowedStatuses) },
    "settings.visibility": { $in: resolveAllowedVisibilities(viewer, mode) },
  };
}

export interface PublicDisplayFlags {
  showProjects: boolean;
  showDisciplines: boolean;
  showMembers: boolean;
}

/** Flags `settings.display.*` — ausente = visível (o default dos eventos é `true`; só `false` explícito esconde). */
export function resolveDisplayFlags(
  display: EventDisplaySettings | null | undefined,
): PublicDisplayFlags {
  return {
    showProjects: display?.showProjects !== false,
    showDisciplines: display?.showDisciplines !== false,
    showMembers: display?.showMembers !== false,
  };
}
