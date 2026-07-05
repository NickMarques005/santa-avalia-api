import { z } from "zod";
import { EventRolePermissionsMapSchema } from "../validations/event.settings.schema";
import { EventLocation } from "@app-types/features/event/event.structure.types";
import { EventPeriod } from "@app-types/features/period/period.types";

// Usado apenas em UpdateEventInfoDto (payload aninhado de edição)
const EventImageDto = z
  .object({
    url: z.string().url("URL de imagem inválida"),
    imageId: z.string().nullable().default(null),
  })
  .optional()
  .nullable();

const LocationSchema = z.object({
  name: z.string().optional(),
  address: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

const PeriodSchema = z.object({
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  timezone: z.string().optional(),
  slots: z.array(z.record(z.string(), z.unknown())).optional(),
  excludedDates: z.array(z.string()).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

const DisciplineCreateSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  isTemplate: z.boolean().optional(),
});

const SimpleProjectSchema = z.object({
  tempId: z.string(),
  name: z.string(),
});

// Alinhado com CreateEventFormValues do frontend
export const CreateEventDto = z.object({
  name: z.string().min(3, "Nome deve ter no mínimo 3 caracteres").max(120, "Nome deve ter no máximo 120 caracteres"),
  shortDescription: z.string().max(160, "Resumo deve ter no máximo 160 caracteres").optional().nullable(),
  // Campos planos de imagem — backend constrói { url, imageId } internamente
  imageUrl: z.string().optional().nullable(),
  imageId: z.string().optional().nullable(),
  // Campos planos de localização
  locationName: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  organizerIds: z.array(z.string()).optional().default([]),
  memberIds: z.array(z.string()).optional().default([]),
  period: PeriodSchema.optional(),
  disciplines: z.array(DisciplineCreateSchema).optional(),
  projects: z.array(SimpleProjectSchema).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});

export type CreateEventInput = z.infer<typeof CreateEventDto>;

export interface CreateEventResponse {
  id: string;
  name: string;
  slug: string;
}

export const UpdateEventInfoDto = z.object({
  name: z.string().min(3).max(120).optional(),
  shortDescription: z.string().max(160).optional(),
  description: z.string().optional(),
  period: PeriodSchema.optional(),
  location: LocationSchema.optional(),
  image: EventImageDto,
});

export type UpdateEventInfoInput = z.infer<typeof UpdateEventInfoDto>;

export const UpdateEventSettingsDto = z.object({
  visibility: z.enum(["public", "private", "unlisted"]).optional(),
  roles: EventRolePermissionsMapSchema,
  chat: z.object({
    enabled: z.boolean(),
    moderationEnabled: z.boolean().optional(),
  }).optional(),
  registration: z.object({
    enabled: z.boolean(),
    requireApproval: z.boolean().optional(),
    maxParticipants: z.number().int().positive().nullable().optional(),
    registrationDeadline: z.string().nullable().optional(),
  }).optional(),
  notifications: z.object({
    emailOnRegistration: z.boolean().optional(),
    emailOnProjectSubmission: z.boolean().optional(),
    notifyRoles: z.array(z.string()).optional(),
    pushEnabled: z.boolean().optional(),
  }).optional(),
  evaluation: z.object({
    anonymous: z.boolean().optional(),
    feedbackVisibleToPublic: z.boolean().optional(),
  }).optional(),
  submissions: z.object({
    allowEditsAfterDeadline: z.boolean().optional(),
  }).optional(),
  formBuilder: z.object({
    allowEditsAfterSubmit: z.boolean().optional(),
    maxCollaboratorsPerBuild: z.number().int().positive().optional(),
  }).optional(),
  feedback: z.object({
    enabled: z.boolean().optional(),
    resultsVisibleToAllEvaluators: z.boolean().optional(),
    anonymousFeedback: z.boolean().optional(),
  }).optional(),
  collaboration: z.object({
    presenceEnabled: z.boolean().optional(),
    showCursors: z.boolean().optional(),
  }).optional(),
});

export type UpdateEventSettingsInput = z.infer<typeof UpdateEventSettingsDto>;

// ---------------------------------------------------------------------------
// Response DTOs
// ---------------------------------------------------------------------------

export type AvailableEventStatus = "upcoming" | "in_progress" | "completed";

export interface EventMemberAvatarResponse {
  id: string;
  name: string;
  avatar?: string | null;
}

/** Retornado por GET /events/featured */
export interface FeaturedEventItemResponse {
  id: string;
  name: string;
  slug: string;
  status: AvailableEventStatus;
  imageUrl?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  locationName?: string | null;
  projectCount: number;
  memberCount: number;
  shortDescription?: string | null;
  isPublished: boolean;
  isOpenForRegistration?: boolean;
  availableVacancies?: number | null;
  allowsDirectJoin?: boolean;
  isUserMember?: boolean;
}

/** Retornado por GET /events/available */
export interface AppEventItemResponse {
  id: string;
  name: string;
  slug: string;
  status: string;
  isPublished: boolean;
  imageUrl?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  locationName?: string | null;
  projectCount: number;
  memberCount: number;
  memberAvatars?: EventMemberAvatarResponse[];
  updatedAt?: string;
  // Identidade do usuário em relação ao evento
  isUserOrganizer?: boolean;
  isEventMember?: boolean;
  // Permissões granulares (derivadas do papel do usuário no evento)
  canEditEvent?: boolean;
  canManageMembers?: boolean;
  canPublish?: boolean;
  canManageSettings?: boolean;
  canModerateChat?: boolean;
  canExportData?: boolean;
  // Inscrição
  allowsDirectJoin?: boolean;
  isOpenForRegistration?: boolean;
}

/** Retornado por GET /events/me */
export interface MyEventItemResponse extends AppEventItemResponse {
  alertType?: "upcoming_soon" | null;
}

/** Retornado por PATCH /events/:id/featured */
export interface EventFeaturedToggleResponse {
  id: string;
  isFeatured: boolean;
}

/** Retornado por GET /events/me/calendar — shape leve para FullCalendar */
export interface CalendarEventItemResponse {
  id: string;
  name: string;
  slug: string;
  status: string;
  isPublished: boolean;
  startDate: string;
  endDate?: string | null;
  imageUrl?: string | null;
  locationName?: string | null;
  isUserOrganizer?: boolean;
  updatedAt?: string;
}

/** Retornado por GET /events/me/awaiting-date */
export interface MyEventsAwaitingDateResponse {
  data: MyEventItemResponse[];
  meta: {
    total: number;
    draftCount: number;
  };
}

// ---------------------------------------------------------------------------
// Event View (GET /events/view/:slug)
// ---------------------------------------------------------------------------

export interface EventViewProjectItem {
  id: string;
  name: string;
  avatarUrl?: string | null;
  status?: string;
}

export interface EventViewDisciplineItem {
  id: string;
  name: string;
  avatarUrl?: string | null;
  description?: string | null;
}

export interface EventViewResources {
  projects: { items: EventViewProjectItem[]; total: number };
  disciplines: { items: EventViewDisciplineItem[]; total: number };
  forms: { items: never[]; total: number };
  evaluations: { items: never[]; total: number };
  reports: { items: never[]; total: number };
}

/** Retornado por GET /events/view/:slug */
export interface EventViewResponse {
  id: string;
  name: string;
  slug: string;
  shortDescription?: string | null;
  description?: string | null;
  status?: string;
  imageUrl?: string | null;
  period?: EventPeriod | null;
  location?: EventLocation | null;
  isPublished: boolean;
  publishedAt?: string | null;
  setupPercent?: number;
  memberCount: number;
  projectCount: number;
  isUserMember: boolean;
  isUserOrganizer: boolean;
  isOpenForRegistration: boolean;
  allowsDirectJoin: boolean;
  availableVacancies?: number | null;
  createdAt: string;
  resources: EventViewResources;
}
