import { EventPeriod } from "@app-types/features/period/period.types";
import { MyEventItemResponse } from "./eventListing.dto";

/** Retornado por GET /events/me/calendar — shape leve para FullCalendar */
export interface CalendarEventItemResponse {
  id: string;
  name: string;
  slug: string;
  status: string;
  isPublished: boolean;
  period: EventPeriod | null;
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
