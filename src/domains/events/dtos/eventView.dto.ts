import { EventLocation } from "@app-types/features/event/event.structure.types";
import { EventPeriod } from "@app-types/features/period/period.types";
import { ProjectGroupMember } from "@app-types/features/project/project.types";

export interface EventViewProjectItem {
  id: string;
  name: string;
  avatarUrl?: string | null;
  description?: string | null;
  status?: string;
  groupMembers?: ProjectGroupMember[];
  membersCount?: number;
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
  isSaved: boolean;
  isOpenForRegistration: boolean;
  allowsDirectJoin: boolean;
  availableVacancies?: number | null;
  createdAt: string;
  resources: EventViewResources;
}
