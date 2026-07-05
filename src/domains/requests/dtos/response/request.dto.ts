import { PaginationMeta } from "@domains/admin/dtos/response/adminUserManagement.dto";
import { UserRoleType } from "@app-types/user/role.types";

export interface CompactUserDto {
  id: string;
  name: string;
  avatar?: string;
  role: UserRoleType;
}

export interface RequestResponseDto {
  id: string;
  type: string;
  status: string;
  priority: string;
  isExpired: boolean;
  requester: {
    id: string;
    name: string;
    email: string;
    avatar?: string;
    currentRole?: string;
  };
  title: string;
  message: string;
  requestedRole?: string;
  eventId?: string;
  eventTitle?: string;
  projectId?: string;
  projectTitle?: string;
  formId?: string;
  formTitle?: string;
  expiresAt?: Date;
  reviewedAt?: Date;
  reviewedBy?: CompactUserDto;
  rejectionReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ListRequestsResponseDto {
  requests: RequestResponseDto[];
  meta: PaginationMeta;
}

export interface RequestStatsDto {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  urgent: number;
}
