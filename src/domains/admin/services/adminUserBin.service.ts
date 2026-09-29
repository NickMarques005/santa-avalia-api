import {
  findBinUsers,
  countBinUsers,
  findBinUserById,
  findBinUsersByIds,
  restoreBinUserById,
  restoreAllBinUsers,
  restoreBinUsersByIds,
  anonymizeBinUserById,
  anonymizeBinUsersByIds,
  findAllBinUsersForDeletion,
  anonymizeAllBinUsers,
} from "../repositories/adminUserBin.repository";
import {
  mapToAdminUserDto,
  calcSkip,
  clampLimit,
} from "../helpers/adminUser.helpers";
import { firebaseAuthService } from "@resources/firebase";
import { NotFoundError } from "@utils/errors";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import {
  ADMIN_USER_DEFAULT_PAGE_LIMIT,
  ADMIN_USER_MAX_PAGE_LIMIT,
} from "../constants/adminUser.constants";
import {
  BinUserResponseDto,
  ListBinResponseDto,
} from "../dtos/response/adminUserBin.dto";

const mapToBinUserDto = async (
  user: Record<string, any>,
): Promise<BinUserResponseDto> => {
  const baseDto = await mapToAdminUserDto(user);
  return {
    ...baseDto,
    deletedAt: user.deletedAt ?? null,
    deletedBy: user.deletedBy ?? null,
  };
};

const listBinUsers = async (opts: {
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ListBinResponseDto> => {
  const page = Math.max(1, opts.page ?? 1);
  const limit = clampLimit(
    opts.limit ?? ADMIN_USER_DEFAULT_PAGE_LIMIT,
    ADMIN_USER_MAX_PAGE_LIMIT,
  );
  const skip = calcSkip(page, limit);

  const [users, total] = await Promise.all([
    findBinUsers({ search: opts.search, skip, limit }),
    countBinUsers({ search: opts.search }),
  ]);

  // mapToBinUserDto agora é async
  const mappedUsers = await Promise.all(
    users.map((user) => mapToBinUserDto(user)),
  );

  return {
    users: mappedUsers,
    meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
  };
};

const restoreUser = async (id: string): Promise<BinUserResponseDto> => {
  const user = await findBinUserById(id);
  if (!user) throw new NotFoundError("Usuário não encontrado na lixeira.");

  if (user.uid) {
    try {
      await firebaseAuthService.userManagement.reactivateUser(user.uid);
    } catch {
      // A reativação do Firebase é feita da melhor maneira possível.
    }
  }

  const restored = await restoreBinUserById(id);
  if (!restored) throw new NotFoundError("Falha ao restaurar o usuário.");

  addTransactionalEmailJob({
    type: "account-restored",
    payload: { name: user.name, email: user.email },
  }).catch(() => {});

  return mapToBinUserDto(restored);
};

const restoreAllUsers = async (): Promise<{ restoredCount: number }> => {
  const binUsers = await findAllBinUsersForDeletion();

  await Promise.allSettled(
    binUsers
      .filter((u) => u.uid)
      .map((u) => firebaseAuthService.userManagement.reactivateUser(u.uid)),
  );

  const result = await restoreAllBinUsers();

  for (const user of binUsers) {
    addTransactionalEmailJob({
      type: "account-restored",
      payload: { name: user.name, email: user.email },
    }).catch(() => {});
  }

  return { restoredCount: result.modifiedCount };
};

const permanentDeleteUser = async (id: string): Promise<void> => {
  const user = await findBinUserById(id);
  if (!user) throw new NotFoundError("Usuário não encontrado na lixeira.");

  if (user.uid) {
    try {
      await firebaseAuthService.userManagement.deleteUser(user.uid);
    } catch {
      // Se usuário do firebase não existir, prossegue para anonymization
    }
  }

  await anonymizeBinUserById(id);
};

const emptyBin = async (): Promise<{ deletedCount: number }> => {
  const binUsers = await findAllBinUsersForDeletion();

  await Promise.allSettled(
    binUsers
      .filter((u) => u.uid)
      .map((u) => firebaseAuthService.userManagement.deleteUser(u.uid)),
  );

  await anonymizeAllBinUsers();
  return { deletedCount: binUsers.length };
};

const restoreManyUsers = async (
  ids: string[],
): Promise<{ restoredCount: number; notFoundIds: string[] }> => {
  const existingUsers = await findBinUsersByIds(ids);
  const foundIdSet = new Set(existingUsers.map((u) => String(u._id)));
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (existingUsers.length > 0) {
    const foundIds = existingUsers.map((u) => String(u._id));

    await Promise.allSettled(
      existingUsers
        .filter((u) => u.uid)
        .map((u) => firebaseAuthService.userManagement.reactivateUser(u.uid)),
    );

    await restoreBinUsersByIds(foundIds);

    for (const user of existingUsers) {
      addTransactionalEmailJob({
        type: "account-restored",
        payload: { name: user.name, email: user.email },
      }).catch(() => {});
    }
  }

  return { restoredCount: existingUsers.length, notFoundIds };
};

const permanentDeleteManyUsers = async (
  ids: string[],
): Promise<{ deletedCount: number; notFoundIds: string[] }> => {
  const existingUsers = await findBinUsersByIds(ids);
  const foundIdSet = new Set(existingUsers.map((u) => String(u._id)));
  const notFoundIds = ids.filter((id) => !foundIdSet.has(id));

  if (existingUsers.length > 0) {
    const foundIds = existingUsers.map((u) => String(u._id));

    await Promise.allSettled(
      existingUsers
        .filter((u) => u.uid)
        .map((u) => firebaseAuthService.userManagement.deleteUser(u.uid)),
    );

    await anonymizeBinUsersByIds(foundIds);
  }

  return { deletedCount: existingUsers.length, notFoundIds };
};

export const adminUserBinService = {
  listBinUsers,
  restoreUser,
  restoreAllUsers,
  permanentDeleteUser,
  emptyBin,
  restoreManyUsers,
  permanentDeleteManyUsers,
};
