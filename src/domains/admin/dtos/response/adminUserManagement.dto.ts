import { AppUserStatus } from "@app-types/user/user.types";
import { UserRoleType } from "@app-types/user/role.types";
import { ProviderId, ProviderType } from "@app-types/provider/provider.types";
import { CompactRecentEventItem } from "@app-types/features/event/event.item.types";

/** Representação completa de um usuário para o painel admin */
export interface AdminUserResponseDto {
  id: string;
  uid: string;
  name: string;
  username: string;
  email: string;
  role: UserRoleType;
  status: AppUserStatus;
  avatar?: string;
  isEmailVerified?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
  providers?: ProviderId[];
  recentEvents?: CompactRecentEventItem[];
}

/** Meta de paginação retornada nas listagens */
export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ListUsersResponseDto {
  users: AdminUserResponseDto[];
  meta: PaginationMeta;
}

export interface UserManagementStatsDto {
  totalUsers: number;
  activeUsers: number;
  pendingUsers: number;
}
