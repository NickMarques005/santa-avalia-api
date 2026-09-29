import {
  AdminEventItemResponseDto,
  AdminEventPaginationMeta,
} from "./adminEventManagement.dto";

export interface BinEventItemResponseDto extends AdminEventItemResponseDto {
  deletedAt: string;
  deletedBy?: string | null;
}

export interface ListBinEventsResponseDto {
  events: BinEventItemResponseDto[];
  meta: AdminEventPaginationMeta;
}
