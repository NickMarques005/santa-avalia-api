import {
  createRequest,
  findPendingRequestByRequesterAndType,
  findRequestsByRequesterId,
  findRequestById,
  countPendingRequestsByRequester,
} from "../repositories/request.repository";
import { findUserByUid } from "@domains/users/repositories/user.repository";
import { findEventById } from "@domains/events/repositories/event.repository";
import { findProjectById } from "@domains/projects/repositories/project.repository";
import { FormModel } from "@domains/forms/models/form.model";
import { BadRequestError, NotFoundError, ConflictError } from "@utils/errors";
import { APP_ROLE_KEYS } from "@app-types/user/role.types";
import { RequestResponseDto } from "../dtos/response/request.dto";
import { mapToRequestDto } from "../helpers/request.helpers";
import { Types } from "mongoose";

const createRoleChangeRequest = async (
  requesterUid: string,
  payload: { requestedRole: string; message: string },
): Promise<RequestResponseDto> => {
  const user = await findUserByUid(requesterUid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  if (!(APP_ROLE_KEYS as readonly string[]).includes(payload.requestedRole)) {
    throw new BadRequestError("Cargo solicitado inválido.");
  }

  if (user.role === payload.requestedRole) {
    throw new BadRequestError("Você já possui o cargo solicitado.");
  }

  const requesterId = user._id.toString();
  const existing = await findPendingRequestByRequesterAndType(requesterId, "role_change");
  if (existing) {
    throw new ConflictError("Você já possui uma solicitação de troca de cargo pendente.");
  }

  const request = await createRequest({
    type: "role_change",
    priority: "medium",
    requesterId: new Types.ObjectId(requesterId),
    requesterName: user.name,
    title: "Solicitação de mudança de cargo",
    message: payload.message,
    requestedRole: payload.requestedRole,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });

  return mapToRequestDto(request.toObject());
};

const createAccountValidationRequest = async (
  requesterUid: string,
  payload: { message?: string },
): Promise<RequestResponseDto> => {
  const user = await findUserByUid(requesterUid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  if (user.status !== "awaiting_approval") {
    throw new BadRequestError("Sua conta não está pendente de aprovação.");
  }

  const requesterId = user._id.toString();
  const existing = await findPendingRequestByRequesterAndType(requesterId, "account_validation");
  if (existing) {
    throw new ConflictError(
      "Você já possui uma solicitação de validação pendente. Aguarde a análise do administrador.",
    );
  }

  const request = await createRequest({
    type: "account_validation",
    priority: "high",
    requesterId: new Types.ObjectId(requesterId),
    requesterName: user.name,
    title: `Validação de conta — ${user.name}`,
    message:
      payload.message ||
      `${user.name} (${user.email}) solicita validação de acesso ao sistema.`,
    expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
  });

  return mapToRequestDto(request.toObject());
};

const createEventAccessRequest = async (
  requesterUid: string,
  payload: { eventId: string; message: string },
): Promise<RequestResponseDto> => {
  const user = await findUserByUid(requesterUid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const event = await findEventById(payload.eventId);
  if (!event) throw new NotFoundError("Evento não encontrado.");

  const requesterId = user._id.toString();
  const existing = await findPendingRequestByRequesterAndType(requesterId, "event_access");
  if (existing) {
    throw new ConflictError("Você já possui uma solicitação de acesso a evento pendente.");
  }

  const request = await createRequest({
    type: "event_access",
    priority: "medium",
    requesterId: new Types.ObjectId(requesterId),
    requesterName: user.name,
    title: `Solicitação de acesso ao evento — ${event.name}`,
    message: payload.message,
    eventId: payload.eventId,
    eventTitle: event.name,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });

  return mapToRequestDto(request.toObject());
};

const createProjectEvaluationRequest = async (
  requesterUid: string,
  payload: { projectId: string; formId: string; message: string },
): Promise<RequestResponseDto> => {
  const user = await findUserByUid(requesterUid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const project = await findProjectById(payload.projectId);
  if (!project) throw new NotFoundError("Projeto não encontrado.");

  const form = await FormModel.findById(payload.formId).lean();
  if (!form) throw new NotFoundError("Formulário não encontrado.");

  const requesterId = user._id.toString();
  const existing = await findPendingRequestByRequesterAndType(
    requesterId,
    "project_evaluation",
  );
  if (existing) {
    throw new ConflictError("Você já possui uma solicitação de avaliação de projeto pendente.");
  }

  const request = await createRequest({
    type: "project_evaluation",
    priority: "medium",
    requesterId: new Types.ObjectId(requesterId),
    requesterName: user.name,
    title: `Solicitação de avaliação — ${project.name}`,
    message: payload.message,
    projectId: payload.projectId,
    projectTitle: project.name,
    formId: payload.formId,
    formTitle: form.title,
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });

  return mapToRequestDto(request.toObject());
};

const listMyRequests = async (requesterUid: string): Promise<RequestResponseDto[]> => {
  const user = await findUserByUid(requesterUid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const requests = await findRequestsByRequesterId(user._id.toString());
  return requests.map(mapToRequestDto);
};

const getRequestById = async (
  requesterUid: string,
  id: string,
): Promise<RequestResponseDto> => {
  const user = await findUserByUid(requesterUid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const request = await findRequestById(id);
  if (!request) throw new NotFoundError("Solicitação não encontrada.");

  const requesterId =
    (request.requesterId as any)._id?.toString() ?? request.requesterId.toString();

  if (requesterId !== user._id.toString()) {
    throw new NotFoundError("Solicitação não encontrada.");
  }

  return mapToRequestDto(request);
};

const getMyPendingCount = async (requesterUid: string): Promise<number> => {
  const user = await findUserByUid(requesterUid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  return countPendingRequestsByRequester(user._id.toString());
};

export const userRequestService = {
  createRoleChangeRequest,
  createAccountValidationRequest,
  createEventAccessRequest,
  createProjectEvaluationRequest,
  listMyRequests,
  getMyPendingCount,
  getRequestById,
};
