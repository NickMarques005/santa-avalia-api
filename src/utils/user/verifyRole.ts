import { USER_ROLE_ENUM } from "../../enums/userRole";
import { findUserByEmailAndRole } from "../../domains/users/repositories/user.repository";
import {
  rolesRestrictedFromSignUp,
  rolesRestrictedFromSignIn,
  UserRoleType,
} from "../../types/user/role.types";
import { UserData } from "../../types/user/user.types";

// ─────────────────────────────────────────
// Verificação de cargo
// ─────────────────────────────────────────

export const verifyRole = (role?: string): role is UserRoleType => {
  return Object.values(USER_ROLE_ENUM).includes(role as USER_ROLE_ENUM);
};

export const checkUserRole = async (
  user: UserData,
  role?: UserRoleType
): Promise<boolean> => {
  const isRole = Object.values(USER_ROLE_ENUM).includes(role as USER_ROLE_ENUM);

  if (!isRole || user.role !== role) {
    return false;
  }

  const userFound = await findUserByEmailAndRole(user.email, role);
  return !!userFound;
};

// ─────────────────────────────────────────
// Verificação de domínio institucional
// ─────────────────────────────────────────

/**
 * Verifica se o e-mail pertence ao domínio institucional configurado.
 * Não leva o cargo em consideração — apenas o domínio do e-mail.
 */
export const isInstitutionalEmail = (email: string): boolean => {
  const allowedDomain =
    process.env.INSTITUTIONAL_DOMAIN?.toLowerCase() || "unisanta.br";

  const domain = email.split("@")[1]?.toLowerCase();
  return domain === allowedDomain;
};

// ─────────────────────────────────────────
// Validações institucionais por contexto
// ─────────────────────────────────────────

/**
 * Valida se o cargo pode criar conta com o e-mail informado.
 *
 * Cargos na criação de conta exigem e-mail institucional.
 * Cargos não restritos podem usar qualquer domínio.
 */
export const canSignUpWithEmail = (
  email: string,
  role: UserRoleType
): boolean => {
  if (!rolesRestrictedFromSignUp.includes(role)) return true;
  return isInstitutionalEmail(email);
};

/**
 * Valida se o cargo pode fazer login com o e-mail informado.
 *
 * Cargos no login exigem e-mail institucional.
 * Cargos não restritos podem usar qualquer domínio.
 */
export const canSignInWithEmail = (
  email: string,
  role: UserRoleType
): boolean => {
  if (!rolesRestrictedFromSignIn.includes(role)) return true;
  return isInstitutionalEmail(email);
};