import { RequestModel } from "../models/request.model";
import {
  CreateRequestPayload,
  FindRequestsOpts,
  RequestStatus,
  RequestType,
} from "../types/request.local.types";

export const createRequest = async (payload: CreateRequestPayload) => {
  const request = new RequestModel(payload);
  return request.save();
};

export const findRequests = async ({
  type,
  status,
  priority,
  skip = 0,
  limit = 10,
}: FindRequestsOpts) => {
  const query: Record<string, any> = {};
  if (type) query.type = type;
  if (status) query.status = status;
  if (priority) query.priority = priority;

  return RequestModel.find(query)
    .populate("requesterId", "name email avatar role")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countRequests = async ({
  type,
  status,
  priority,
}: Pick<FindRequestsOpts, "type" | "status" | "priority">): Promise<number> => {
  const query: Record<string, any> = {};
  if (type) query.type = type;
  if (status) query.status = status;
  if (priority) query.priority = priority;

  return RequestModel.countDocuments(query).exec();
};

export const findRequestById = async (id: string) =>
  RequestModel.findById(id).populate("requesterId", "name email avatar role").lean();

export const findPendingRequestByRequesterAndType = async (
  requesterId: string,
  type: RequestType,
) => RequestModel.findOne({ requesterId, type, status: "pending" }).lean();

export const findRequestsByRequesterId = async (requesterId: string) =>
  RequestModel.find({ requesterId }).sort({ createdAt: -1 }).lean();

export const updateRequestStatus = async (
  id: string,
  status: RequestStatus,
  reviewedById: string,
  rejectionReason?: string,
) =>
  RequestModel.findByIdAndUpdate(
    id,
    {
      $set: {
        status,
        reviewedAt: new Date(),
        reviewedById,
        ...(rejectionReason ? { rejectionReason } : {}),
      },
    },
    { new: true },
  ).lean();
