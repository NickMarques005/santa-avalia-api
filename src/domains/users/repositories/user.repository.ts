import { UserModel } from "../models/user.model";
import { UserRoleType } from "../../../types/user/role.types";
import { AppUser, UserData } from "../../../types/user/user.types";
import { FindUsersOpts } from "../types/user.local.types";
import {
  escapeRegex,
  formatUserLean,
  mapToAppUser,
} from "../helpers/format.helpers";

/* ==============================
    Busca paginada (startsWith)
   ==============================
   - Busca por username, name ou email que COMEÇA com o termo.
   - Paginada via skip/limit.
   - Exclui usuários soft-deleted e opcionalmente um uid (usuário corrente).
   - Retorna usuários já formatados com `formatUserLean`.
*/
export const findUsersMatchingLean = async ({
  search = "",
  skip = 0,
  limit = 10,
  excludeUid = "",
}: FindUsersOpts): Promise<AppUser[]> => {
  const query: any = { isDeleted: false };

  if (excludeUid) query.uid = { $ne: excludeUid };

  if (search && search.trim().length > 0) {
    const escaped = escapeRegex(search.trim());
    const startsWithRegex = new RegExp("^" + escaped, "i");
    query.$or = [
      { username: startsWithRegex },
      { name: startsWithRegex },
      { email: startsWithRegex },
    ];
  }

  // Selecior somente os campos que compõem AppUser
  const projection = "username email name avatar role uid";

  const users = await UserModel.find(query)
    .select(projection)
    .sort({ updatedAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  return users.map(mapToAppUser);
};

/* ==============================
      Contagem para paginação
   ==============================
   - Conta o total de documentos que batem com a mesma query usada na listagem.
   - Útil para meta { total }.
*/
export const countUsersMatching = async ({
  search = "",
  excludeUid = "",
}: {
  search?: string;
  excludeUid?: string;
}): Promise<number> => {
  const query: any = { isDeleted: false };
  if (excludeUid) query.uid = { $ne: excludeUid };

  if (search && search.trim().length > 0) {
    const escaped = escapeRegex(search.trim());
    const startsWithRegex = new RegExp("^" + escaped, "i");
    query.$or = [
      { username: startsWithRegex },
      { name: startsWithRegex },
      { email: startsWithRegex },
    ];
  }

  return UserModel.countDocuments(query).exec();
};

/* ==============================
        Sugestões simples
   ==============================
   - Heurística básica atual: ordena por `updatedAt` desc (usuários mais "ativos").
   - Exclui o usuário corrente e usuários soft-deleted.
   - Retorna lista paginada já formatada.
   -
   - Observações: para sugestões "melhores" futuramente:
     * usar aggregate com mutual events (quando `recentEvents` existir),
     * usar $sample para aleatoriedade,
     * ou usar um motor de recomendação.
*/
export const findSuggestedUsersLean = async ({
  excludeUid = "",
  skip = 0,
  limit = 10,
}: {
  excludeUid?: string;
  skip?: number;
  limit?: number;
}): Promise<AppUser[]> => {
  const query: any = { isDeleted: false };
  if (excludeUid) query.uid = { $ne: excludeUid };

  const projection = "username email name avatar role uid";

  const users = await UserModel.find(query)
    .select(projection)
    .sort({ updatedAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  return users.map(mapToAppUser);
};

/**
 * ========================================
 *            Buscas (Finders)
 * ========================================
 */

// Por Email
export const findUserByEmail = (email: string) => UserModel.findOne({ email });
export const findUserByEmailLean = async (email: string) => {
  const user = await UserModel.findOne({ email }).lean();
  return formatUserLean(user);
};

// Por ID
export const findUserById = (_id: string) => UserModel.findById(_id);
export const findUserByIdLean = async (_id: string) => {
  const user = await UserModel.findById(_id).lean();
  return formatUserLean(user);
};

// Por UID
export const findUserByUid = (uid: string) => UserModel.findOne({ uid });
export const findUserByUidLean = async (uid: string) => {
  const user = await UserModel.findOne({ uid }).lean();
  return formatUserLean(user);
};

// Por Username
export const findUserByUsername = (username: string) =>
  UserModel.findOne({ username });
export const findUserByUsernameLean = async (username: string) => {
  const user = await UserModel.findOne({ username }).lean();
  return formatUserLean(user);
};

// Por Email + Role
export const findUserByEmailAndRole = (email: string, role: UserRoleType) =>
  UserModel.findOne({ email, role });

export const findUserByEmailAndRoleLean = async (
  email: string,
  role: UserRoleType
) => {
  const user = await UserModel.findOne({ email, role }).lean();
  return formatUserLean(user);
};

// Inclui soft deleted
export const findUserByUidIncludingDeleted = async (uid: string) => {
  const user = await UserModel.findOne({ uid }).lean();
  return formatUserLean(user);
};

export const findCollaboratorsMatchingLean = async ({
  search = "",
  skip = 0,
  limit = 10,
  excludeUid = "",
}: FindUsersOpts) => findUsersMatchingLean({ search, skip, limit, excludeUid });

export const countCollaboratorsMatching = async ({
  search = "",
  excludeUid = "",
}: {
  search?: string;
  excludeUid?: string;
}) => countUsersMatching({ search, excludeUid });

export const findSuggestedCollaboratorsLean = async ({
  excludeUid = "",
  skip = 0,
  limit = 10,
}: {
  excludeUid?: string;
  skip?: number;
  limit?: number;
}) => findSuggestedUsersLean({ excludeUid, skip, limit });

/**
 * ========================================
 *         Criação e Atualização
 * ========================================
 */

// Criação
export const createUser = async (userData: UserData) => {
  const user = new UserModel(userData);
  return await user.save();
};

// Atualizações por UID
export const updateUserByUid = (
  uid: string,
  updates: Partial<Pick<UserData, "name" | "avatar" | "avatarId">>
) => UserModel.findOneAndUpdate({ uid }, { $set: updates }, { new: true });

export const updateUserByUidLean = async (
  uid: string,
  updates: Partial<Pick<UserData, "name" | "avatar" | "avatarId" | "username">>
) => {
  const user = await UserModel.findOneAndUpdate(
    { uid },
    { $set: updates },
    { new: true }
  ).lean();
  return formatUserLean(user);
};

// Inicializa staticPopups para usuários que ainda não possuem o campo (migração)
export const initializeStaticPopupsByUid = (uid: string) =>
  UserModel.findOneAndUpdate(
    { uid, staticPopups: { $exists: false } },
    { $set: { staticPopups: { welcome: { completedAt: null } } } },
    { new: true }
  ).lean();

// Marca o welcome popup como concluído (completedAt = agora)
export const completeWelcomePopupByUid = (uid: string) =>
  UserModel.findOneAndUpdate(
    { uid },
    { $set: { "staticPopups.welcome.completedAt": new Date() } },
    { new: true }
  ).lean();

/**
 * ========================================
 *        Soft Delete / Reativação
 * ========================================
 */

export const softDeleteUserByUid = (uid: string) =>
  UserModel.findOneAndUpdate(
    { uid },
    {
      $set: {
        uid: "",
        isDeleted: true,
        deletedAt: new Date(),
        avatar: "",
        avatarId: null,
      },
    },
    { new: true }
  );

export const reactivateUserByUid = (uid: string) =>
  UserModel.updateOne(
    { uid },
    {
      $unset: { deletedAt: "" },
      $set: { isDeleted: false },
    }
  ).exec();

/**
 * ========================================
 *          Helpers auxiliares
 * ========================================
 */

export const generateUniqueUsername = async (base: string): Promise<string> => {
  const sanitizedBase = base
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[^a-z0-9]/g, "");

  let username = sanitizedBase;
  let counter = 1;

  while (await UserModel.exists({ username })) {
    username = `${sanitizedBase}${counter++}`;
  }

  return username;
};
