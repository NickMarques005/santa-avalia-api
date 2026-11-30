import { UserModel } from "../models/user.model";
import { UserRoleType } from "../../../types/user/role.types";
import { AppUser, CompactAppUser, UserData } from "../../../types/user/user.types";
import { FindUsersOpts } from "../types/user.local.types";
import {
  escapeRegex,
  formatUserLean,
  mapToAppUser,
  mapToCompactAppUser,
} from "../helpers/format.helper";
import { ProfileAbout } from "@app-types/profile/profile.types";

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
  excludeUserIds = [],
}: FindUsersOpts): Promise<CompactAppUser[]> => {
  const query: any = { isDeleted: false };

  if (excludeUid) query.uid = { $ne: excludeUid };
  if (excludeUserIds.length > 0) query._id = { $nin: excludeUserIds };

  if (search && search.trim().length > 0) {
    const escaped = escapeRegex(search.trim());
    const startsWithRegex = new RegExp("^" + escaped, "i");
    // email entra no filtro (busca por email ainda funciona) mas NÃO é
    // selecionado abaixo — resultado é exibido numa lista de busca pra
    // qualquer usuário que pesquisa, e email é dado sensível demais pra
    // devolver aí (ver mapToCompactAppUser).
    query.$or = [
      { username: startsWithRegex },
      { name: startsWithRegex },
      { email: startsWithRegex },
    ];
  }

  // Só os campos que compõem CompactAppUser — sem email, de propósito.
  const projection = "username name avatar role uid";

  const users = await UserModel.find(query)
    .select(projection)
    .sort({ updatedAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  return users.map(mapToCompactAppUser);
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
  excludeUserIds = [],
}: {
  search?: string;
  excludeUid?: string;
  excludeUserIds?: string[];
}): Promise<number> => {
  const query: any = { isDeleted: false };
  if (excludeUid) query.uid = { $ne: excludeUid };
  if (excludeUserIds.length > 0) query._id = { $nin: excludeUserIds };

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
}): Promise<CompactAppUser[]> => {
  const query: any = { isDeleted: false };
  if (excludeUid) query.uid = { $ne: excludeUid };

  // Sem email de propósito, ver findUsersMatchingLean acima.
  const projection = "username name avatar role uid";

  const users = await UserModel.find(query)
    .select(projection)
    .sort({ updatedAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();

  return users.map(mapToCompactAppUser);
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
  role: UserRoleType,
) => {
  const user = await UserModel.findOne({ email, role }).lean();
  return formatUserLean(user);
};

// Inclui soft deleted
export const findUserByUidIncludingDeleted = async (uid: string) => {
  const user = await UserModel.findOne({ uid }).lean();
  return formatUserLean(user);
};

/** `_id -> AppUser` pra `ids` — usado pra enriquecer listagens cross-usuário (ex: `createdBy` em Formulários Recentes) sem N buscas individuais. */
export const findUsersByIdsLean = async (ids: string[]): Promise<Map<string, AppUser>> => {
  if (ids.length === 0) return new Map();
  const projection = "username email name avatar role";
  const users = await UserModel.find({ _id: { $in: ids } }).select(projection).lean();
  return new Map(users.map((u: any) => [String(u._id), mapToAppUser(u)]));
};

/** Usuários ativos (não excluídos) de `ids`, só com o papel — para validar adições em lote. */
export const findActiveUsersByIdsLean = (ids: string[]) =>
  UserModel.find({ _id: { $in: ids }, isDeleted: { $ne: true }, status: "active" }).select("_id role").lean();

/** Ids (string) dos usuários ativos de `ids` cuja conta tem um dos `roles`. */
export const findUserIdsByRoles = async (ids: string[], roles: string[]): Promise<string[]> => {
  if (ids.length === 0 || roles.length === 0) return [];
  const rows = await UserModel.find({ _id: { $in: ids }, role: { $in: roles }, isDeleted: { $ne: true } })
    .select("_id")
    .lean();
  return rows.map((row) => String(row._id));
};

export const findCollaboratorsMatchingLean = async ({
  search = "",
  skip = 0,
  limit = 10,
  excludeUid = "",
  excludeUserIds = [],
}: FindUsersOpts) =>
  findUsersMatchingLean({ search, skip, limit, excludeUid, excludeUserIds });

export const countCollaboratorsMatching = async ({
  search = "",
  excludeUid = "",
  excludeUserIds = [],
}: {
  search?: string;
  excludeUid?: string;
  excludeUserIds?: string[];
}) => countUsersMatching({ search, excludeUid, excludeUserIds });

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
/** Leitura enxuta para outros domínios (a projeção vem de quem chama). */
export const findUsersByIdsSelect = (ids: string[], select: string) =>
  UserModel.find({ _id: { $in: ids } }).select(select).lean().exec();

/** Ids de usuários pelo nome (busca). */
export const findUserIdsByName = (regex: RegExp, limit: number) =>
  UserModel.find({ name: regex }).select("_id").limit(limit).lean().exec();

export const createUser = async (userData: UserData) => {
  const user = new UserModel(userData);
  return await user.save();
};

// Atualizações por UID
export const updateUserByUid = (
  uid: string,
  updates: Partial<Pick<UserData, "name" | "avatar" | "avatarId">>,
) => UserModel.findOneAndUpdate({ uid }, { $set: updates }, { new: true });

export const updateUserByUidLean = async (
  uid: string,
  updates: Partial<Pick<UserData, "name" | "avatar" | "avatarId" | "username" | "isProfilePrivate">> &
    Partial<Record<`about.${keyof ProfileAbout}`, string>>,
) => {
  const user = await UserModel.findOneAndUpdate(
    { uid },
    { $set: updates },
    { new: true },
  ).lean();
  return formatUserLean(user);
};

// Inicializa staticPopups para usuários que ainda não possuem o campo (migração)
export const initializeStaticPopupsByUid = (uid: string) =>
  UserModel.findOneAndUpdate(
    { uid, staticPopups: { $exists: false } },
    { $set: { staticPopups: { welcome: { completedAt: null } } } },
    { new: true },
  ).lean();

// Marca o welcome popup como concluído (completedAt = agora)
export const completeWelcomePopupByUid = (uid: string) =>
  UserModel.findOneAndUpdate(
    { uid },
    { $set: { "staticPopups.welcome.completedAt": new Date() } },
    { new: true },
  ).lean();

// Registra o aceite dos documentos legais (versões + data)
export const acceptLegalByUid = (
  uid: string,
  versions: { termsVersion: string; privacyVersion: string },
) =>
  UserModel.findOneAndUpdate(
    { uid },
    { $set: { legal: { ...versions, acceptedAt: new Date() } } },
    { new: true },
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
    { new: true },
  );

/** Contas excluídas há mais tempo que o corte e ainda não anonimizadas (job de retenção). */
export const findUsersPendingAnonymization = (cutoff: Date) =>
  UserModel.find({ isDeleted: true, isAnonymized: { $ne: true }, deletedAt: { $lte: cutoff } })
    .select("_id uid email")
    .lean();

export const reactivateUserByUid = (uid: string) =>
  UserModel.updateOne(
    { uid },
    {
      $unset: { deletedAt: "" },
      $set: { isDeleted: false },
    },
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

/**
 * ========================================
 *   Limpeza de contas admin não confirmadas
 * ========================================
 */

/**
 * Usuários criados pelo admin (requiresPasswordSetup: true) que nunca
 * confirmaram a conta, criados antes do cutoff informado. Exclui usuários
 * já movidos para a lixeira (isDeleted: true), pois esses já seguem o
 * fluxo de soft delete/restauração existente.
 */
export const findUnconfirmedAdminCreatedUsersOlderThan = (cutoff: Date) =>
  UserModel.find({
    requiresPasswordSetup: true,
    isDeleted: false,
    createdAt: { $lt: cutoff },
  });

/** Hard delete — usado apenas pelo job de limpeza de contas nunca confirmadas. */
export const hardDeleteUserById = (id: string) =>
  UserModel.deleteOne({ _id: id });

/**
 * Todos os documentos (uid, email, isAnonymized) — usado pelo job de
 * reconciliação Firebase/Mongo para cruzar os dois lados em memória.
 */
export const findAllUsersForSyncCheck = () =>
  UserModel.find({}).select("_id uid email isAnonymized").lean();

export const updateUserForExecuteApprovalSideEffects = (requesterId: any) =>
    UserModel.findByIdAndUpdate(requesterId, { $set: { status: "active" } });

export const updateUserForExecuteApprovalSideEffects2 = (requesterId: any, requestedRole: any) =>
    UserModel.findByIdAndUpdate(requesterId, { $set: { role: requestedRole } });
