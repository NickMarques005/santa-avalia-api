import { WithDocument } from "@app-types/models/generic.model.types";
import { Types, Document } from "mongoose";

export type RequestType =
  | "role_change_request"
  | "account_validation"
  | "team_join_request"
  | "permission_request";

export type RequestStatus = "pending" | "approved" | "rejected" | "expired";

export type RequestPriority = "low" | "medium" | "high" | "urgent";

export interface IRequest {
  type: RequestType;
  status: RequestStatus;
  priority: RequestPriority;
  requesterId: Types.ObjectId;
  title: string;
  message: string;
  requestedRole?: string | null;
  requestedTeam?: string | null;
  requestedPermissions?: string[];
  expiresAt?: Date | null;
  reviewedAt?: Date | null;
  reviewedById?: string | null; // Firebase UID do admin que revisou
  rejectionReason?: string | null;
}

export type RequestDocument = WithDocument<IRequest>

export type FindRequestsOpts = {
  type?: RequestType;
  status?: RequestStatus;
  priority?: RequestPriority;
  search?: string;
  skip?: number;
  limit?: number;
};

export type CreateRequestPayload = {
  type: RequestType;
  priority: RequestPriority;
  requesterId: Types.ObjectId | string;
  title: string;
  message: string;
  requestedRole?: string;
  expiresAt?: Date;
};

export type FindBinUsersOpts = {
  search?: string;
  skip?: number;
  limit?: number;
};
