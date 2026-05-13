import {
  createRequest,
  findPendingRequestByRequesterAndType,
  findRequestsByRequesterId,
} from "../repositories/request.repository";
import { findUserByUid } from "@domains/users/repositories/user.repository";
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
  const existing = await findPendingRequestByRequesterAndType(requesterId, "role_change_request");
  if (existing) {
    throw new ConflictError("Você já possui uma solicitação de troca de cargo pendente.");
  }

  const request = await createRequest({
    type: "role_change_request",
    priority: "medium",
    requesterId: new Types.ObjectId(requesterId),
    title: `Solicitação de mudança de cargo`,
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
    title: `Validação de conta — ${user.name}`,
    message:
      payload.message ||
      `${user.name} (${user.email}) solicita validação de acesso ao sistema.`,
    expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
  });

  return mapToRequestDto(request.toObject());
};

const listMyRequests = async (requesterUid: string): Promise<RequestResponseDto[]> => {
  const user = await findUserByUid(requesterUid);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  const requests = await findRequestsByRequesterId(user._id.toString());
  return requests.map(mapToRequestDto);
};

export const userRequestService = {
  createRoleChangeRequest,
  createAccountValidationRequest,
  listMyRequests,
};
