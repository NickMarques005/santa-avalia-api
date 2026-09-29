import { AvailableEventStatus } from "./event.common.dto";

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

/** Retornado por PATCH /events/:id/featured */
export interface EventFeaturedToggleResponse {
  id: string;
  isFeatured: boolean;
}
