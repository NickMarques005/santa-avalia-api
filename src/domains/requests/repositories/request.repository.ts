import { RequestModel } from "../models/request.model";
import {
  CreateRequestPayload,
  FindRequestsOpts,
  RequestStatus,
  RequestStatusFilterType,
  RequestType,
} from "../types/request.local.types";
import { mapRequestSortToDatabase } from "../helpers/mapRequestSortToDatabase";

const PRIORITY_ORDER: Record<string, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const buildStatusQuery = (
  statusFilter?: RequestStatusFilterType,
): Record<string, any> => {
  if (!statusFilter) return {};
  const now = new Date();
  switch (statusFilter) {
    case "pending":
      return {
        status: "pending",
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      };
    case "answered":
      return { status: { $in: ["approved", "rejected"] } };
    case "expired":
      return {
        $or: [{ status: "pending", expiresAt: { $ne: null, $lte: now } }],
      };
  }
};

const applySearchToQuery = (
  query: Record<string, any>,
  search?: string,
): void => {
  if (!search) return;
  const searchOr = [
    { title: { $regex: search, $options: "i" } },
    { requesterName: { $regex: search, $options: "i" } },
  ];
  // statusFilter "pending" e "expired" já usam $or — combinar via $and
  if (query.$or) {
    query.$and = [{ $or: query.$or }, { $or: searchOr }];
    delete query.$or;
  } else {
    query.$or = searchOr;
  }
};

export const createRequest = async (payload: CreateRequestPayload) => {
  const request = new RequestModel({
    ...payload,
    priorityOrder: PRIORITY_ORDER[payload.priority] ?? 2,
  });
  return request.save();
};

export const findRequests = async ({
  type,
  statusFilter,
  priority,
  sort,
  search,
  skip = 0,
  limit = 10,
}: FindRequestsOpts) => {
  const query: Record<string, any> = { ...buildStatusQuery(statusFilter) };
  if (type) query.type = type;
  if (priority) query.priority = priority;
  applySearchToQuery(query, search);

  return RequestModel.find(query)
    .populate("requesterId", "name email avatar role")
    .populate("reviewedById", "name avatar role")
    .sort(mapRequestSortToDatabase(sort))
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countPendingRequestsByRequester = async (requesterId: string): Promise<number> => {
  const now = new Date();
  return RequestModel.countDocuments({
    requesterId,
    status: "pending",
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  }).exec();
};

export const countRequests = async ({
  type,
  statusFilter,
  priority,
  search,
}: Pick<
  FindRequestsOpts,
  "type" | "statusFilter" | "priority" | "search"
>): Promise<number> => {
  const query: Record<string, any> = { ...buildStatusQuery(statusFilter) };
  if (type) query.type = type;
  if (priority) query.priority = priority;
  applySearchToQuery(query, search);

  return RequestModel.countDocuments(query).exec();
};

export const findRequestById = async (id: string) =>
  RequestModel.findById(id)
    .populate("requesterId", "name email avatar role")
    .populate("reviewedById", "name avatar role")
    .lean();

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
  )
    .populate("requesterId", "name email avatar role")
    .populate("reviewedById", "name avatar role")
    .lean();

export const deleteRequest = async (id: string) =>
  RequestModel.findByIdAndDelete(id).lean();

export const findRequestsByIds = async (ids: string[]) =>
  RequestModel.find({ _id: { $in: ids } })
    .populate("requesterId", "name email avatar role")
    .populate("reviewedById", "name avatar role")
    .lean();

export const updateManyRequestsStatus = async (
  ids: string[],
  status: RequestStatus,
  reviewedById: string,
) =>
  RequestModel.updateMany(
    { _id: { $in: ids } },
    { $set: { status, reviewedAt: new Date(), reviewedById } },
  );

export const deleteManyRequestsByIds = async (ids: string[]) =>
  RequestModel.deleteMany({ _id: { $in: ids } });
