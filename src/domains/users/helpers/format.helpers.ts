import { AppUser, FormattedUserData } from "@app-types/user/user.types";
import {
  formatStoredUserFromDocument,
  formatUserData,
} from "@utils/helpers/format/formatUserData.helper";

/**
 * mapToAppUser
 * - Converte o documento (lean) retornado pelo mongoose para o shape AppUser
 * - Usa _id ou uid como id, dependendo do que estiver disponível.
 * - Não devolve campos extras do documento.
 */
export const mapToAppUser = (user: any): AppUser => {
  return {
    id: user.id || user._id?.toString() || user.uid || "",
    username: user.username,
    email: user.email,
    name: user.name,
    avatar: user.avatar || "",
    role: user.role,
    recentEvents: user.recentEvents || undefined, // undefined se não existir
  };
};

export const formatUserLean = (user: any): FormattedUserData => {
  if (!user) return user;
  return formatUserData(formatStoredUserFromDocument(user));
};

export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");