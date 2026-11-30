import { IUser } from "@domains/users/models/user.model.types";
import { StoredUserData, FormattedUserData } from "@app-types/user/user.types";
import { Types } from "mongoose";

/**
 * Converte um documento mongoose lean em um StoredUserData formatado
 */
export const formatStoredUserFromDocument = (
  user: IUser & {
    _id: Types.ObjectId;
  }
): StoredUserData => {
  return {
    ...user,
    _id: user._id.toString(),
  };
};

/**
 * Formata um usuário convertendo _id em id
 */
export const formatUserData = (user: StoredUserData): FormattedUserData => {
  const { _id, ...structure } = user;
  return {
    ...structure,
    id: _id,
  };
};

/**
 * Formatar vários usuários
 */
export const formatManyUsers = (users: StoredUserData[]): FormattedUserData[] =>
  users.map(formatUserData);
