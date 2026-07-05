import { GlobalSorterValue } from "@app-types/controls/sorter.types";
import { EventStatus } from "@app-types/features/event/event.structure.types";
import { GlobalPeriodFilterValue } from "@app-types/controls/filter.types";

export interface EventQueryOpts {
  statuses?: EventStatus[] | undefined;
  sort?: GlobalSorterValue | string | undefined;
  onlyPublished?: boolean | undefined;
  [key: string]: any;
}

export interface AvailableEventsQueryOpts extends EventQueryOpts {
  search?: string;
  isPublished?: boolean;
  period?: GlobalPeriodFilterValue;
  updatedPeriod?: GlobalPeriodFilterValue;
}

export interface MyEventsQueryOpts extends EventQueryOpts {
  search?: string;
  updatedPeriod?: GlobalPeriodFilterValue;
  isPublished?: boolean;
}

export interface MyEventsCalendarQueryOpts {
  isPublished?: boolean;
}
