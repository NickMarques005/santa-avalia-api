import {
  findRequests,
  countRequests,
  findRequestById,
  updateRequestStatus,
} from "../repositories/request.repository";
import { UserModel } from "@domains/users/models/user.model";
import { NotFoundError, BadRequestError } from "@utils/errors";
import { addNotificationJob } from "@resources/queues/workers/notifications/notification.job";
import {
  FindRequestsOpts,
  RequestPriority,
  RequestStatus,
  RequestType,
} from "../types/request.local.types";
import { ListRequestsResponseDto, RequestResponseDto } from "../dtos/response/request.dto";
import { mapToRequestDto } from "../helpers/request.helpers";

const listRequests = async (opts: {
  type?: string;
  status?: string;
  priority?: string;
  page?: number;
  limit?: number;
}): Promise<ListRequestsResponseDto> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(Math.max(1, opts.limit ?? 10), 100);
  const skip = (page - 1) * limit;

  const queryOpts: FindRequestsOpts = {
    skip,
    limit,
    type: opts.type as RequestType | undefined,
    status: opts.status as RequestStatus | undefined,
    priority: opts.priority as RequestPriority | undefined,
  };

  const [requests, total] = await Promise.all([
    findRequests(queryOpts),
    countRequests(queryOpts),
  ]);

  return {
    requests: requests.map(mapToRequestDto),
    meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

const approveRequest = async (id: string, adminId: string): Promise<RequestResponseDto> => {
  const request = await findRequestById(id);
  if (!request) throw new NotFoundError("Solicitação não encontrada.");
  if (request.status !== "pending") throw new BadRequestError("Solicitação já foi processada.");

  if (request.type === "account_validation") {
    await UserModel.findByIdAndUpdate(request.requesterId, { $set: { status: "active" } });
  }

  if (request.type === "role_change_request" && request.requestedRole) {
    await UserModel.findByIdAndUpdate(request.requesterId, {
      $set: { role: request.requestedRole },
    });
  }

  const updated = await updateRequestStatus(id, "approved", adminId);
  if (!updated) throw new NotFoundError("Falha ao atualizar solicitação.");

  const requesterId = (request.requesterId as any)._id?.toString() ?? request.requesterId.toString();
  addNotificationJob({
    userId: requesterId,
    title: "Solicitação aprovada",
    message: `Sua solicitação "${request.title}" foi aprovada.`,
    type: "solicitation",
    content: {
      solicitationId: id,
      solicitationStatus: "approved",
      solicitationType: request.type,
    },
  }).catch(() => {});

  return mapToRequestDto(updated);
};

const rejectRequest = async (
  id: string,
  adminId: string,
  rejectionReason: string,
): Promise<RequestResponseDto> => {
  const request = await findRequestById(id);
  if (!request) throw new NotFoundError("Solicitação não encontrada.");
  if (request.status !== "pending") throw new BadRequestError("Solicitação já foi processada.");

  const updated = await updateRequestStatus(id, "rejected", adminId, rejectionReason);
  if (!updated) throw new NotFoundError("Falha ao atualizar solicitação.");

  const requesterId = (request.requesterId as any)._id?.toString() ?? request.requesterId.toString();
  addNotificationJob({
    userId: requesterId,
    title: "Solicitação recusada",
    message: `Sua solicitação "${request.title}" foi recusada.`,
    type: "solicitation",
    content: {
      solicitationId: id,
      solicitationStatus: "rejected",
      solicitationType: request.type,
      rejectionReason,
    },
  }).catch(() => {});

  return mapToRequestDto(updated);
};

export const adminRequestService = { listRequests, approveRequest, rejectRequest };
