import {
  findBinUsers,
  countBinUsers,
  findBinUserById,
  restoreBinUserById,
  restoreAllBinUsers,
  anonymizeBinUserById,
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

export const adminUserBinService = {
  listBinUsers,
  restoreUser,
  restoreAllUsers,
  permanentDeleteUser,
  emptyBin,
};
