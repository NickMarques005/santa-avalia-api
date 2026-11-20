import crypto from "crypto";
import { UserRecord } from "firebase-admin/auth";
import { firebaseAuthService } from "@resources/firebase";
import { handleFirebaseError } from "@utils/handlers/response/errors/firebaseErrorHandler";
import { createVerificationAccountToken } from "@domains/auth/repositories/verificationToken.repository";
import { addNotificationJob } from "@resources/queues/workers/notifications/notification.job";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";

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
} from "../constants/adminUser.constants";

import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";

//  Listagem com paginação
const listUsers = async (opts: {
  search?: string;
  page?: number;
  limit?: number;
  status?: string;
  isEmailVerified?: boolean;
}): Promise<ListUsersResponseDto> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(
    opts.limit ?? ADMIN_USER_DEFAULT_PAGE_LIMIT,
    ADMIN_USER_MAX_PAGE_LIMIT,
  );
  const skip = calcSkip(page, limit);
  const status = opts.status as FindAdminUsersOpts["status"];
  const { isEmailVerified } = opts;

  const [users, total] = await Promise.all([
    findAdminUsers({ search: opts.search, skip, limit, status, isEmailVerified }),
    countAdminUsers({ search: opts.search, status, isEmailVerified }),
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
//  Usuário criado pelo admin sempre nasce status "active" + isEmailVerified: false
//  + requiresPasswordSetup: true — o admin já é a autoridade que concedeu o
//  acesso, então "awaiting_approval" não se aplica. A única pendência é a
//  posse do email (verificação) e a definição da senha real pelo usuário.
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

  let existsInFirebase = true;
  try {
    await firebaseAuthService.userManagement.getUserByEmail(payload.email);
  } catch (error) {
    if ((error as any).code === "auth/user-not-found") {
      existsInFirebase = false;
    } else {
      handleFirebaseError(error);
    }
  }
  if (existsInFirebase) {
    throw new BadRequestError("Esse E-mail já está registrado no Firebase!");
  }

  // Senha aleatória apenas para satisfazer a exigência do Firebase — nunca
  // exposta (não retorna na resposta, não é logada, não é enviada por email).
  // O usuário define a senha real ao confirmar a verificação de conta.
  const randomPassword = crypto.randomBytes(32).toString("hex");

  let firebaseUser: UserRecord;
  try {
    firebaseUser = await firebaseAuthService.userManagement.createUser(
      payload.email,
      randomPassword,
    );
  } catch (error) {
    handleFirebaseError(error);
  }

  const created = await createAdminUser({
    ...payload,
    username,
    uid: firebaseUser.uid,
    status: "active",
    isEmailVerified: false,
    requiresPasswordSetup: true,
  });

  const verifyAccountToken = await createVerificationAccountToken(created._id.toString());

  try {
    await addTransactionalEmailJob({
      type: "account-verification",
      payload: {
        name: payload.name,
        email: payload.email,
        role: payload.role,
        verifyLink: `${process.env.FRONTEND_AUTH_URL}/verificar-conta?token=${verifyAccountToken}&requiresPasswordSetup=true`,
      },
    });
  } catch (err) {
    console.error("Erro ao enfileirar email de verificação:", err);
  }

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
const ROLE_LABELS: Record<string, string> = {
  administrador: "Administrador",
  gerente: "Gerente",
  avaliador: "Avaliador",
};

const updateUser = async (
  id: string,
  payload: UpdateUserPayload,
): Promise<AdminUserResponseDto> => {
  if (Object.keys(payload).length === 0) {
    throw new BadRequestError("Nenhum campo para atualizar foi enviado.");
  }

  // Cargo anterior: o aviso "seu cargo mudou" só sai quando muda de fato, e o popup mostra o que foi liberado.
  const previousRole = payload.role ? (await findAdminUserById(id))?.role : undefined;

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

  if (payload.role && payload.role !== previousRole) {
    addNotificationJob({
      userId: updated._id.toString(),
      title: "Cargo atualizado",
      message: `Seu cargo foi alterado para ${ROLE_LABELS[payload.role] ?? payload.role}.`,
      type: "account",
      trigger: "account_role_changed",
      content: { action: "role_changed", previousRole: previousRole ?? undefined, newRole: payload.role },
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
  // O admin nunca se desativa sozinho: perderia o acesso na hora (vale também para o lote).
  if (deletedBy && user.uid === deletedBy) {
    throw new BadRequestError("Você não pode mover a própria conta para a lixeira.", "CANNOT_TRASH_SELF");
  }

  const deletedByOid = await resolveUserObjectId(deletedBy);
  await softDeleteAdminUserById(id, deletedByOid);

  if (user.uid) {
    try {
      await firebaseAuthService.userManagement.softDeleteUser(user.uid);
    } catch {
      // Firebase soft delete is best-effort
    }
  }

  addTransactionalEmailJob({
    type: "account-deactivated",
    payload: { name: user.name, email: user.email },
  }).catch(() => {});
};

//  Stats gerais de gerenciamento
const getUserManagementStats = async (): Promise<UserManagementStatsDto> => {
  return getUserManagementStatsRepo();
};

//  Soft delete em lote - lixeira
const removeManyUsersToTrash = async (
  ids: string[],
  deletedBy?: string,
): Promise<{ movedCount: number; notFoundIds: string[] }> => {
  const existingUsers = await findAdminUsersByIds(ids);
  if (deletedBy && existingUsers.some((u) => u.uid === deletedBy)) {
    throw new BadRequestError("Você não pode mover a própria conta para a lixeira.", "CANNOT_TRASH_SELF");
  }
  const foundIdSet = new Set(existingUsers.map((u) => String(u._id)));
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (existingUsers.length > 0) {
    const foundIds = existingUsers.map((u) => String(u._id));
    const deletedByOid = await resolveUserObjectId(deletedBy);
    await softDeleteAdminUsersByIds(foundIds, deletedByOid);

    await Promise.allSettled(
      existingUsers
        .filter((u) => u.uid)
        .map((u) => firebaseAuthService.userManagement.softDeleteUser(u.uid)),
    );

    for (const user of existingUsers) {
      addTransactionalEmailJob({
        type: "account-deactivated",
        payload: { name: user.name, email: user.email },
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
