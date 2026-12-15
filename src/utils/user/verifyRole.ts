import { USER_ROLE_ENUM } from "../../enums/userRole";
import { findUserByEmailAndRole } from "../../domains/users/repositories/user.repository";
import { UserRoleType } from "../../types/user/role.types";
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

// Regras de e-mail institucional: domains/accessPolicy (configuráveis pelo admin).