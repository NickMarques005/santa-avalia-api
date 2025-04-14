import { UserRole } from "../../enums/userRole";
import { UserRoleType } from "../../types/user/role";

// Verificação de papél do usuário
export const verifyRole = (role?: string): role is UserRoleType => {
    return Object.values(UserRole).includes(role as UserRole);
};