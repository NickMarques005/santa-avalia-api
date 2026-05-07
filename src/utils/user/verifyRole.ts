import { UserRole } from "../../enums/userRole";
import { findUserByEmailAndRole } from "../../domains/users/repositories/user.repository";
import { institutionalRestrictedRoles, UserRoleType } from "../../types/user/role.types";
import { UserData } from "../../types/user/user.types";

// Verificação de papel do usuário
export const verifyRole = (role?: string): role is UserRoleType => {
  return Object.values(UserRole).includes(role as UserRole);
};

export const checkUserRole = async (
  user: UserData,
  role?: UserRoleType
): Promise<boolean> => {
  const isRole = Object.values(UserRole).includes(role as UserRole);

  if (!isRole || user.role !== role) {
    return false;
  }

  const userFound = await findUserByEmailAndRole(user.email, role);

  return !!userFound;
};

export const validateInstitutionalUser = (
  email: string,
  role: UserRoleType
): boolean => {
  if (!institutionalRestrictedRoles.includes(role)) {
    return true;
  }

  const allowedDomain =
    process.env.INSTITUTIONAL_DOMAIN?.toLowerCase() || "unisanta.br";

  const domain = email.split("@")[1]?.toLowerCase();

  return domain === allowedDomain;
};