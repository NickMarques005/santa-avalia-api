import { AppRoles, UserRoleType } from "@app-types/user/role.types";

export const EVENT_STATUSES = [
  "draft",
  "upcoming",
  "in_progress",
  "closed",
  "completed",
  "cancelled",
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/**
 * `closed` = encerrado (o evento acabou: manual ou pelo agendador); `completed` = concluído (encerrado E com as
 * tarefas principais 100% — promoção automática, ver `promoteEventToCompleted`). Para as regras ("o evento já
 * terminou") os dois valem igual: use `isEventFinished`/`EVENT_FINISHED_STATUSES`, nunca `=== "completed"`.
 */
export const EVENT_FINISHED_STATUSES: EventStatus[] = ["closed", "completed"];
export const isEventFinished = (status: string | null | undefined): boolean =>
  status === "closed" || status === "completed";

/**
 * Cruza dois eixos: listado (aparece em busca/listagem pra usuário logado) e
 * exposto na rota pública sem auth (ainda não implementada — ver
 * eventAvailable.repository.ts e retrieveEventById para o que já é aplicado).
 *
 *              | listado (logado) | link direto | rota pública sem auth |
 * public       | sim               | sim          | sim                    |
 * internal     | sim               | sim          | não                    |
 * unlisted     | não               | sim          | sim, só por link       |
 * private      | não               | não          | não                    |
 */
export const EVENT_VISIBILITIES = ["public", "internal", "unlisted", "private"] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];

/** papéis usados nas permissões do evento */
export type EventRole = "organizador" | AppRoles;

/** imagem de ilustração do evento (url explicita + metadados leves) */
export interface EventImage {
  url: string;
  imageId: string | null;
}

export interface EventLocation {
  name?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
}

// validators
export const isValidEventStatus = (v?: string | null): v is EventStatus =>
  !!v && (EVENT_STATUSES as readonly string[]).includes(v);

export const isValidEventVisibility = (v?: string | null): v is EventVisibility =>
  !!v && (EVENT_VISIBILITIES as readonly string[]).includes(v);

// Normalizer: aceita formats comuns de query (single, csv, array)
export function normalizeStatuses(raw?: string | string[] | null): EventStatus[] | undefined {
  if (raw === undefined || raw === null) return undefined;

  const arr = Array.isArray(raw) ? raw.flatMap(String) : [String(raw)];
  const flattened = arr
    .map((s) => (s || "").split(",").map((t) => t.trim()))
    .flat()
    .filter(Boolean);

  const valid = (flattened as string[]).filter((s) => isValidEventStatus(s)) as EventStatus[];
  return valid.length > 0 ? valid : undefined;
}

// Normalizer for visibility (single only)
export function normalizeVisibility(raw?: string | null): EventVisibility | undefined {
  if (!raw) return undefined;
  const v = String(raw).trim();
  return isValidEventVisibility(v) ? v : undefined;
}