import { v4 as uuidv4 } from "uuid";
import { firebaseAuthService } from "@resources/firebase";
import { addNotificationJob } from "@resources/queues/workers/notifications/notification.job";
import { addAccountDeactivatedEmailJob } from "@resources/queues/workers/mail/accountDeactivated/accountDeactivated.mail.job";

import {
  findAdminUsers,
  countAdminUsers,
  findAdminUserById,
  findAdminUsersByIds,
  findAdminUserByEmail,
  findAdminUserByUsername,
  createAdminUser,
  updateAdminUserById,
  softDeleteAdminUserById,
  softDeleteAdminUsersByIds,
  getUserManagementStats as getUserManagementStatsRepo,
} from "../repositories/adminUserManagement.repository";

import { generateUniqueUsername } from "@domains/users/repositories/user.repository";

import {
  CreateUserPayload,
  FindAdminUsersOpts,
  UpdateUserPayload,
} from "../types/adminUserManagement.local.types";

import {
  AdminUserResponseDto,
  ListUsersResponseDto,
  UserManagementStatsDto,
} from "../dtos/response/adminUserManagement.dto";

import {
  mapToAdminUserDto,
  calcSkip,
  clampLimit,
} from "../helpers/adminUser.helpers";

import {
  ADMIN_USER_DEFAULT_PAGE_LIMIT,
  ADMIN_USER_MAX_PAGE_LIMIT,
  INSTITUTIONAL_EMAIL_DOMAIN,
} from "../constants/adminUser.constants";

import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { AppUserStatus } from "@app-types/user/user.types";

//  Listagem com paginação
const listUsers = async (opts: {
  search?: string;
  page?: number;
  limit?: number;
  status?: string;
}): Promise<ListUsersResponseDto> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(
    opts.limit ?? ADMIN_USER_DEFAULT_PAGE_LIMIT,
    ADMIN_USER_MAX_PAGE_LIMIT,
  );
  const skip = calcSkip(page, limit);
  const status = opts.status as FindAdminUsersOpts["status"];

  const [users, total] = await Promise.all([
    findAdminUsers({ search: opts.search, skip, limit, status }),
    countAdminUsers({ search: opts.search, status }),
  ]);

  // Agora mapToAdminUserDto é async, então precisamos usar Promise.all
  const mappedUsers = await Promise.all(
    users.map((user) => mapToAdminUserDto(user)),
  );

  return {
    users: mappedUsers,
    meta: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

//  Busca individual
const getUserById = async (id: string): Promise<AdminUserResponseDto> => {
  const user = await findAdminUserById(id);
  if (!user) throw new NotFoundError("Usuário não encontrado.");
  return mapToAdminUserDto(user);
};

//  Criação manual pelo admin
const createUser = async (
  payload: CreateUserPayload,
): Promise<AdminUserResponseDto> => {
  // Valida unicidade de email
  const existingEmail = await findAdminUserByEmail(payload.email);
  if (existingEmail)
    throw new ConflictError("Já existe um usuário com esse e-mail.");

  // Gera username único caso já exista um igual
  const username = await generateUniqueUsername(
    payload.username || payload.name,
  );

  // Define status inicial:
  // - skipVerification ou email institucional - active
  // - demais - awaiting_approval
  const isInstitutional = payload.email.endsWith(INSTITUTIONAL_EMAIL_DOMAIN);
  const status: AppUserStatus =
    payload.skipVerification || isInstitutional
      ? "active"
      : "awaiting_approval";

  const uid = uuidv4(); // UID gerado localmente (sem Firebase auth para criação manual)

  const created = await createAdminUser({
    ...payload,
    username,
    uid,
    status,
    isEmailVerified: payload.skipVerification ?? false,
  });

  addNotificationJob({
    userId: created._id.toString(),
    title: "Bem-vindo ao SantaAvalia",
    message: `Sua conta foi criada com o perfil ${payload.role}. Verifique seu e-mail para ativar o acesso.`,
    type: "account",
    content: { action: "account_created", newRole: payload.role },
  }).catch(() => {});

  return mapToAdminUserDto(created.toObject());
};

//  Atualização parcial
const updateUser = async (
  id: string,
  payload: UpdateUserPayload,
): Promise<AdminUserResponseDto> => {
  if (Object.keys(payload).length === 0) {
    throw new BadRequestError("Nenhum campo para atualizar foi enviado.");
  }

  const updated = await updateAdminUserById(id, payload);
  if (!updated) throw new NotFoundError("Usuário não encontrado.");

  if (payload.status === "inactive") {
    addNotificationJob({
      userId: updated._id.toString(),
      title: "Conta desativada",
      message:
        "Sua conta foi desativada por um administrador. Entre em contato se houver dúvidas.",
      type: "account",
      content: { action: "status_changed", newStatus: "inactive" },
    }).catch(() => {});
  }

  if (payload.role) {
    addNotificationJob({
      userId: updated._id.toString(),
      title: "Cargo atualizado",
      message: `Seu cargo foi alterado para ${payload.role}.`,
      type: "account",
      content: { action: "role_changed", newRole: payload.role },
    }).catch(() => {});
  }

  return mapToAdminUserDto(updated);
};

//  Soft delete - lixeira
const removeUserToTrash = async (
  id: string,
  deletedBy?: string,
): Promise<void> => {
  const user = await findAdminUserById(id);
  if (!user) throw new NotFoundError("Usuário não encontrado.");

  await softDeleteAdminUserById(id, deletedBy);

  if (user.uid) {
    try {
      await firebaseAuthService.userManagement.softDeleteUser(user.uid);
    } catch {
      // Firebase soft delete is best-effort
    }
  }

  addAccountDeactivatedEmailJob({
    name: user.name,
    email: user.email,
  }).catch(() => {});
};

//  Stats gerais de gerenciamento
const getUserManagementStats = async (): Promise<UserManagementStatsDto> => {
  return getUserManagementStatsRepo();
};

//  Soft delete em lote - lixeira
const removeManyUsersToTrash = async (
  ids: string[],
): Promise<{ movedCount: number; notFoundIds: string[] }> => {
  const existingUsers = await findAdminUsersByIds(ids);
  const foundIdSet = new Set(existingUsers.map((u) => String(u._id)));
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (existingUsers.length > 0) {
    const foundIds = existingUsers.map((u) => String(u._id));
    await softDeleteAdminUsersByIds(foundIds);

    await Promise.allSettled(
      existingUsers
        .filter((u) => u.uid)
        .map((u) => firebaseAuthService.userManagement.softDeleteUser(u.uid)),
    );

    for (const user of existingUsers) {
      addAccountDeactivatedEmailJob({
        name: user.name,
        email: user.email,
      }).catch(() => {});
    }
  }

  return { movedCount: existingUsers.length, notFoundIds };
};

//  Export do service
export const adminUserManagementService = {
  listUsers,
  getUserById,
  createUser,
  updateUser,
  removeUserToTrash,
  removeManyUsersToTrash,
  getUserManagementStats,
};
