import { z } from "zod";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";

/** Categorias filtráveis na listagem: roles de app + "organizador" (flag em organizerIds, não é role). */
export const EVENT_MEMBER_FILTER_KEYS = ["organizador", ...APP_ROLE_KEYS] as const;
export type EventMemberFilterKey = (typeof EVENT_MEMBER_FILTER_KEYS)[number];

// `roles=a&roles=b` (array) ou `roles=a,b` (string) — ambos viram array.
const rolesQueryParam = z.preprocess(
  (v) =>
    typeof v === "string"
      ? v.split(",").map((s) => s.trim()).filter(Boolean)
      : v,
  z.array(z.enum(EVENT_MEMBER_FILTER_KEYS)).optional(),
);

export const ListEventMembersQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().default(20),
  search: z.string().trim().optional(),
  /** Filtro legado (um único role; organizadores entram pelo role de usuário). */
  role: z.enum(APP_ROLE_KEYS).optional(),
  /**
   * Filtro empilhável por categoria (OR entre as selecionadas). Organizador é
   * categoria própria e exclusiva: quem é organizador só casa com "organizador",
   * nunca com o role de usuário — mesma regra dos contadores em `meta.counts`.
   */
  roles: rolesQueryParam,
});

export type ListEventMembersQueryInput = z.infer<typeof ListEventMembersQuerySchema>;

/** Body de POST /events/:id/members — adição direta (settings.registration.allowDirectAdd) */
export const AddEventMembersDto = z.object({
  members: z
    .array(
      z.object({
        userId: z.string(),
        isOrganizer: z.boolean().optional(),
      }),
    )
    .min(1, "Informe ao menos um usuário."),
});

export type AddEventMembersInput = z.infer<typeof AddEventMembersDto>;

/** Item de GET /events/:id/members */
export interface EventMemberListItemResponse {
  id: string;
  uid: string;
  name: string;
  username?: string;
  avatar?: string | null;
  role: string;
  isOrganizer: boolean;
  joinedAt: string | null;
  joinMethod: "entry_request" | "entry_invite" | "direct_add" | null;
}
