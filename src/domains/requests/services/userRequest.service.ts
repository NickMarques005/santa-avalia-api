import {
  createRequest,
  findPendingRequestByRequesterAndType,
  findRequestsByRequesterId,
  findRequestById,
  countPendingRequestsByRequester,
} from "../repositories/request.repository";
import { findUserByUid } from "@domains/users/repositories/user.repository";
import { BadRequestError, NotFoundError, ConflictError } from "@utils/errors";
import { APP_ROLE_KEYS, UserRoleType } from "@app-types/user/role.types";
import { accessPolicyService } from "@domains/accessPolicy/services/accessPolicy.service";
import { RequestResponseDto } from "../dtos/response/request.dto";
import { mapToRequestDto } from "../helpers/request.helper";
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

  // Sem pedir cargo em que a conta não conseguiria entrar (regras de acesso).
  await accessPolicyService.assertCanSignIn(user.email, payload.requestedRole as UserRoleType);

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
  listMyRequests,
  getMyPendingCount,
  getRequestById,
};
