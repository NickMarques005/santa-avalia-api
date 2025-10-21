import { GlobalSorterValue } from "@app-types/controls/sorter.types";
import { EventStatus } from "@app-types/features/event/event.structure.types";

export interface EventQueryOpts {
  statuses?: EventStatus[] | undefined;
  sort?: GlobalSorterValue | string | undefined;
  onlyPublished?: boolean | undefined;
  [key: string]: any;
}
