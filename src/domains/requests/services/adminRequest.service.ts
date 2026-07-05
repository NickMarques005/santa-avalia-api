import {
  findRequests,
  countRequests,
  findRequestById,
  findRequestsByIds,
  updateRequestStatus,
  updateManyRequestsStatus,
  deleteRequest,
  deleteManyRequestsByIds,
} from "../repositories/request.repository";
import { findUserByUid, findUserById } from "@domains/users/repositories/user.repository";
import { UserModel } from "@domains/users/models/user.model";
import { findEventById } from "@domains/events/repositories/event.repository";
import { findProjectById } from "@domains/projects/repositories/project.repository";
import { FormModel } from "@domains/forms/models/form.model";
import { NotFoundError, BadRequestError } from "@utils/errors";
import { addNotificationJob } from "@resources/queues/workers/notifications/notification.job";
import { addAccountRestoredEmailJob } from "@resources/queues/workers/mail/accountRestored/accountRestored.mail.job";
import { addRequestRejectedEmailJob } from "@resources/queues/workers/mail/requestRejected/requestRejected.mail.job";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";
import { FindRequestsOpts } from "../types/request.local.types";
import { ListRequestsQueryDto } from "../dtos/request/request.dto";
import { ListRequestsResponseDto, RequestResponseDto } from "../dtos/response/request.dto";
import { mapToRequestDto } from "../helpers/request.helpers";

// Valida entidades referenciadas e executa side effects de aprovação.
// Lança antes de qualquer mutação — updateRequestStatus nunca é chamado se isso falhar.
const executeApprovalSideEffects = async (request: any): Promise<void> => {
  const requesterId = (request.requesterId as any)._id?.toString() ?? request.requesterId.toString();

  if (request.type === "account_validation") {
    const user = await findUserById(requesterId);
    if (!user) throw new NotFoundError("Usuário solicitante não encontrado.");
    await UserModel.findByIdAndUpdate(requesterId, { $set: { status: "active" } });
  }

  if (request.type === "account_reactivation") {
    const user = await findUserById(requesterId);
    if (!user) throw new NotFoundError("Usuário solicitante não encontrado.");
    await UserModel.findByIdAndUpdate(requesterId, { $set: { status: "active" } });
    addAccountRestoredEmailJob({ name: user.name, email: user.email }).catch(() => {});
  }

  if (request.type === "role_change") {
    if (!request.requestedRole || !(APP_ROLE_KEYS as readonly string[]).includes(request.requestedRole)) {
      throw new BadRequestError("Cargo solicitado inválido ou não informado.");
    }
    const user = await findUserById(requesterId);
    if (!user) throw new NotFoundError("Usuário solicitante não encontrado.");
    await UserModel.findByIdAndUpdate(requesterId, { $set: { role: request.requestedRole } });
  }

  if (request.type === "event_access") {
    if (!request.eventId) throw new BadRequestError("ID do evento não informado na solicitação.");
    const event = await findEventById(request.eventId);
    if (!event) throw new NotFoundError("Evento referenciado não encontrado.");
    // TODO: implementar lógica de concessão de acesso ao evento
  }

  if (request.type === "project_evaluation") {
    if (!request.projectId) throw new BadRequestError("ID do projeto não informado na solicitação.");
    if (!request.formId) throw new BadRequestError("ID do formulário não informado na solicitação.");
    const project = await findProjectById(request.projectId);
    if (!project) throw new NotFoundError("Projeto referenciado não encontrado.");
    const form = await FormModel.findById(request.formId).lean();
    if (!form) throw new NotFoundError("Formulário referenciado não encontrado.");
    // TODO: implementar lógica de atribuição de avaliação de projeto
  }
};

const listRequests = async (opts: ListRequestsQueryDto): Promise<ListRequestsResponseDto> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(Math.max(1, opts.limit ?? 10), 100);
  const skip = (page - 1) * limit;

  const queryOpts: FindRequestsOpts = {
    skip,
    limit,
    type: opts.type,
    statusFilter: opts.statusFilter,
    priority: opts.priority,
    sort: opts.sort,
    search: opts.search,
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

const approveRequest = async (
  id: string,
  adminFirebaseUid: string,
): Promise<RequestResponseDto> => {
  const request = await findRequestById(id);
  if (!request) throw new NotFoundError("Solicitação não encontrada.");
  if (request.status !== "pending") throw new BadRequestError("Solicitação já foi processada.");

  const isExpired = request.expiresAt && new Date(request.expiresAt) < new Date();
  if (isExpired) throw new BadRequestError("Esta solicitação expirou e não pode ser aprovada.");

  const admin = await findUserByUid(adminFirebaseUid);
  if (!admin) throw new NotFoundError("Administrador não encontrado.");
  const adminMongoId = admin._id.toString();

  await executeApprovalSideEffects(request);

  const updated = await updateRequestStatus(id, "approved", adminMongoId);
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
  adminFirebaseUid: string,
  rejectionReason: string,
): Promise<RequestResponseDto> => {
  const request = await findRequestById(id);
  if (!request) throw new NotFoundError("Solicitação não encontrada.");
  if (request.status !== "pending") throw new BadRequestError("Solicitação já foi processada.");

  const isExpired = request.expiresAt && new Date(request.expiresAt) < new Date();
  if (isExpired) throw new BadRequestError("Esta solicitação expirou e não pode ser rejeitada.");

  const admin = await findUserByUid(adminFirebaseUid);
  if (!admin) throw new NotFoundError("Administrador não encontrado.");
  const adminMongoId = admin._id.toString();

  const requesterId = (request.requesterId as any)._id?.toString() ?? request.requesterId.toString();
  const requester = await findUserById(requesterId);
  if (!requester) throw new NotFoundError("Usuário solicitante não encontrado.");

  const updated = await updateRequestStatus(id, "rejected", adminMongoId, rejectionReason);
  if (!updated) throw new NotFoundError("Falha ao atualizar solicitação.");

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

  addRequestRejectedEmailJob({
    name: requester.name,
    email: requester.email,
    requestTitle: request.title,
    rejectionReason,
  }).catch(() => {});

  return mapToRequestDto(updated);
};

const getRequestById = async (id: string): Promise<RequestResponseDto> => {
  const request = await findRequestById(id);
  if (!request) throw new NotFoundError("Solicitação não encontrada.");

  return mapToRequestDto(request);
};

const removeRequest = async (id: string): Promise<void> => {
  const request = await findRequestById(id);
  if (!request) throw new NotFoundError("Solicitação não encontrada.");

  await deleteRequest(id);
};

const approveManyRequests = async (
  ids: string[],
  adminFirebaseUid: string,
): Promise<{ approvedCount: number; skippedIds: string[] }> => {
  const admin = await findUserByUid(adminFirebaseUid);
  if (!admin) throw new NotFoundError("Administrador não encontrado.");
  const adminMongoId = admin._id.toString();

  const requests = await findRequestsByIds(ids);
  const foundIdSet = new Set(requests.map((r) => (r._id as any).toString()));
  const skippedIds = ids.filter((id) => !foundIdSet.has(id));
  const toApprove: string[] = [];
  const pendingNotifications: Parameters<typeof addNotificationJob>[0][] = [];

  const now = new Date();

  for (const request of requests) {
    const requestId = (request._id as any).toString();
    const isExpired = request.expiresAt && new Date(request.expiresAt) < now;

    if (request.status !== "pending" || isExpired) {
      skippedIds.push(requestId);
      continue;
    }

    try {
      await executeApprovalSideEffects(request);
    } catch (_err) {
      skippedIds.push(requestId);
      continue;
    }

    const requesterId = (request.requesterId as any)._id?.toString() ?? request.requesterId.toString();

    toApprove.push(requestId);
    pendingNotifications.push({
      userId: requesterId,
      title: "Solicitação aprovada",
      message: `Sua solicitação "${request.title}" foi aprovada.`,
      type: "solicitation",
      content: {
        solicitationId: requestId,
        solicitationStatus: "approved",
        solicitationType: request.type,
      },
    });
  }

  if (toApprove.length > 0) {
    await updateManyRequestsStatus(toApprove, "approved", adminMongoId);
  }

  for (const job of pendingNotifications) {
    addNotificationJob(job).catch(() => {});
  }

  return { approvedCount: toApprove.length, skippedIds };
};

const removeManyRequests = async (
  ids: string[],
): Promise<{ deletedCount: number; notFoundIds: string[] }> => {
  const existing = await findRequestsByIds(ids);
  const foundIdSet = new Set(existing.map((r) => (r._id as any).toString()));
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  let deletedCount = 0;
  if (foundIdSet.size > 0) {
    const result = await deleteManyRequestsByIds([...foundIdSet]);
    deletedCount = result.deletedCount ?? 0;
  }

  return { deletedCount, notFoundIds };
};

const getPendingCount = async (): Promise<number> => {
  return countRequests({ statusFilter: "pending" });
};

export const adminRequestService = {
  listRequests,
  getRequestById,
  getPendingCount,
  approveRequest,
  rejectRequest,
  removeRequest,
  approveManyRequests,
  removeManyRequests,
};
