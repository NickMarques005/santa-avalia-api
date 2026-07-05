import { WithDocument } from "@app-types/models/generic.model.types";
import { Types } from "mongoose";

export type RequestType =
  | "account_validation"
  | "account_reactivation"
  | "role_change"
  | "event_access"
  | "project_evaluation";

export type RequestStatus = "pending" | "approved" | "rejected";

export type RequestStatusFilterType = "pending" | "answered" | "expired";

export type RequestPriority = "low" | "medium" | "high" | "urgent";

export const REQUEST_SORT_VALUES = [
  "dateDesc",
  "dateAsc",
  "nameAsc",
  "nameDesc",
  "priorityDesc",
  "priorityAsc",
] as const;

// dateDesc/dateAsc/nameAsc/nameDesc herdam de GlobalSorterValue; priorityDesc/Asc são específicos de requests
export type RequestSortType = (typeof REQUEST_SORT_VALUES)[number];

export interface IRequest {
  type: RequestType;
  status: RequestStatus;
  priority: RequestPriority;
  priorityOrder: number;
  requesterId: Types.ObjectId;
  requesterName: string;
  title: string;
  message: string;
  // role_change_request
  requestedRole?: string;
  // event_access_request
  eventId?: string;
  eventTitle?: string;
  // project_evaluation_request
  projectId?: string;
  projectTitle?: string;
  formId?: string;
  formTitle?: string;
  expiresAt?: Date;
  reviewedAt?: Date;
  reviewedById?: Types.ObjectId;
  rejectionReason?: string;
}

export type RequestDocument = WithDocument<IRequest>;

export type FindRequestsOpts = {
  type?: RequestType;
  statusFilter?: RequestStatusFilterType;
  priority?: RequestPriority;
  sort?: RequestSortType;
  search?: string;
  skip?: number;
  limit?: number;
};

export type CreateRequestPayload = {
  type: RequestType;
  priority: RequestPriority;
  requesterId: Types.ObjectId | string;
  requesterName: string;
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
};
