import { Types } from "mongoose";
import { GlobalSorterValue } from "@app-types/controls/sorter.types";
import { EventStatus } from "@app-types/features/event/event.structure.types";
import { GlobalPeriodFilterValue } from "@app-types/controls/filter.types";

export interface EventQueryOpts {
  status?: EventStatus | undefined;
  sort?: GlobalSorterValue | string | undefined;
  onlyPublished?: boolean | undefined;
  [key: string]: any;
}

export interface AvailableEventsQueryOpts extends EventQueryOpts {
  search?: string;
  isPublished?: boolean;
  period?: GlobalPeriodFilterValue;
  updatedPeriod?: GlobalPeriodFilterValue;
  /** aba "Salvos" — filtra só eventos salvos pelo usuário autenticado */
  savedOnly?: boolean;
}

export interface MyEventsQueryOpts extends EventQueryOpts {
  search?: string;
  updatedPeriod?: GlobalPeriodFilterValue;
  isPublished?: boolean;
  /** "active" (padrão, exclui arquivados) | "archived" (só arquivados) */
  lifecycle?: "active" | "archived";
  /** `?canEdit=true`: só eventos que o usuário pode editar. */
  canEdit?: boolean;
  /** Preenchido pelo service a partir de `canEdit` — mesma regra do resolvePermissions (organizador ou papel com canEditEvent). */
  editableBy?: { userId: Types.ObjectId; role?: string };
}

export interface MyEventsCalendarQueryOpts {
  isPublished?: boolean;
}
