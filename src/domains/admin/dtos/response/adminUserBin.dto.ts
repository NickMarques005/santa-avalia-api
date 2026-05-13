import {
  AdminUserResponseDto,
  PaginationMeta,
} from "./adminUserManagement.dto";

export interface BinUserResponseDto extends AdminUserResponseDto {
  deletedAt: Date | null;
  deletedBy: string | null;
}

export interface ListBinResponseDto {
  users: BinUserResponseDto[];
  meta: PaginationMeta;
}
