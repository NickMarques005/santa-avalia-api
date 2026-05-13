import { PaginationMeta } from "@domains/admin/dtos/response/adminUserManagement.dto";

export interface RequestResponseDto {
  id: string;
  type: string;
  status: string;
  priority: string;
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
  expiresAt?: Date;
  reviewedAt?: Date;
  reviewedBy?: { id: string; name: string };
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
