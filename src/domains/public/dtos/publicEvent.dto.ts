import { z } from "zod";
import { EventLocation } from "@app-types/features/event/event.structure.types";
import { EventPeriod } from "@app-types/features/period/period.types";
import { PublicDisplayFlags, PublicEventStatus } from "../helpers/publicVisibility.helper";
import { publicLimitField, publicPageField, publicSearchField } from "./publicShared.dto";

/* ───────────────────────── Entrada (query) ───────────────────────── */

export const PUBLIC_EVENT_SORTS = [
  "eventDate",
  "dateAsc",
  "dateDesc",
  "nameAsc",
  "nameDesc",
  "members",
] as const;
export type PublicEventSort = (typeof PUBLIC_EVENT_SORTS)[number];

export const PUBLIC_EVENT_STATUS_FILTERS = ["all", "in_progress", "upcoming", "completed"] as const;
export type PublicEventStatusFilter = (typeof PUBLIC_EVENT_STATUS_FILTERS)[number];

export const ListPublicEventsQueryDto = z.object({
  page: publicPageField,
  limit: publicLimitField(20),
  search: publicSearchField,
  status: z.enum(PUBLIC_EVENT_STATUS_FILTERS).default("all"),
  /** `eventDate` (padrão): em andamento → próximos (mais perto primeiro) → encerrados (mais recente primeiro). */
  sort: z.enum(PUBLIC_EVENT_SORTS).default("eventDate"),
});
export type ListPublicEventsQuery = z.infer<typeof ListPublicEventsQueryDto>;

export const ListPublicEventOptionsQueryDto = z.object({
  page: publicPageField,
  limit: publicLimitField(20),
  search: publicSearchField,
});
export type ListPublicEventOptionsQuery = z.infer<typeof ListPublicEventOptionsQueryDto>;

export const ListPublicEventDisciplinesQueryDto = z.object({
  page: publicPageField,
  limit: publicLimitField(50),
});
export type ListPublicEventDisciplinesQuery = z.infer<typeof ListPublicEventDisciplinesQueryDto>;

export const ListPublicEventCollaboratorsQueryDto = z.object({
  page: publicPageField,
  limit: publicLimitField(50),
});
export type ListPublicEventCollaboratorsQuery = z.infer<typeof ListPublicEventCollaboratorsQueryDto>;

/* ───────────────────────── Saída (respostas) ───────────────────────── */

/** Item de lista/carrossel/card. `id` é só uma chave estável; a identidade pública é o `slug`. */
export interface PublicEventItem {
  id: string;
  slug: string;
  name: string;
  shortDescription: string | null;
  imageUrl: string | null;
  status: PublicEventStatus;
  /** ISO-8601 UTC (`effectiveStartAt`). */
  startDate: string | null;
  /** ISO-8601 UTC — o fim que vale (considera prorrogação). */
  endDate: string | null;
  locationName: string | null;
  /** Total de membros do evento (equipe). */
  memberCount: number;
  /** Projetos públicos do evento; 0 quando o organizador escondeu os projetos (`display.showProjects`). */
  projectCount: number;
}

/** Prévia de projeto público para o AvatarGroup dos cards — nunca grupo, e-mail ou nota. */
export interface PublicProjectPreview {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/** Evento em andamento do botão "Em andamento" do header (`GET /public/events/live`). */
export interface PublicLiveEventItem extends PublicEventItem {
  /** Poucos projetos públicos (mais recentes); `[]` quando o organizador escondeu os projetos. */
  projectsPreview: PublicProjectPreview[];
}

/** Pessoa exibível (organizador/membro do evento) — nunca e-mail, uid, papel ou RA. */
export interface PublicPerson {
  id: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
}

export interface PublicEventDetails extends PublicEventItem {
  /** Slug vigente. Diferente do pedido quando o acesso veio por um slug antigo → o front faz `replace`. */
  canonicalSlug: string;
  description: string | null;
  period: EventPeriod | null;
  /** `null` quando o evento não foi prorrogado. */
  extension: PublicEventExtension | null;
  location: EventLocation | null;
  /** Vazio quando `display.showMembers = false`. */
  organizers: PublicPerson[];
  /** Prévia (organizadores primeiro). Vazio quando `display.showMembers = false`. */
  members: PublicPerson[];
  /** 0 quando `display.showDisciplines = false`. */
  disciplineCount: number;
  /** PENDENTE: o evento ainda não tem tags/categorias no model — sempre `[]`. */
  tags: string[];
  /** O front esconde as abas conforme estes flags. */
  display: PublicDisplayFlags;
  /** Resultados do evento (Fase 6): `published` só com o evento encerrado e os resultados liberados pelo organizador. */
  results: PublicEventResults;
}

/** Prorrogação do fim do evento. `days` = datas (YYYY-MM-DD, fuso do evento) que só existem por causa dela. */
export interface PublicEventExtension {
  /** ISO-8601 UTC — o fim original. */
  previousEndAt: string;
  /** ISO-8601 UTC — o fim prorrogado. */
  newEndAt: string;
  days: string[];
}

export interface PublicEventResults {
  published: boolean;
  /** ISO-8601 UTC; `null` quando não publicados. */
  publishedAt: string | null;
}

/** Opção do combobox de eventos (filtro de `/projetos/todos`). */
export interface PublicEventOption {
  slug: string;
  name: string;
  imageUrl: string | null;
}

/** Card do hero da landing: o item + até 3 membros para o grupo de avatares (vazio quando o evento esconde membros). */
export interface PublicEventHeroItem extends PublicEventItem {
  memberPreview: PublicPerson[];
}

export interface PublicEventsLanding {
  inProgress: PublicEventHeroItem[];
  /** Os primeiros vão para o hero (por isso a prévia de membros); o resto, para o carrossel. */
  upcoming: PublicEventHeroItem[];
  recent: PublicEventItem[];
}

export interface PublicDisciplineItem {
  id: string;
  name: string;
  description: string | null;
  avatarUrl: string | null;
}
