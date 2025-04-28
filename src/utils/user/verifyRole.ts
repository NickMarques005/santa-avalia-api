import { UserRole } from "../../enums/userRole";
import { UserRoleType } from "../../types/user/role";
import { UserData } from "../../types/user/user";

// Verificação de papél do usuário
export const verifyRole = (role?: string): role is UserRoleType => {
    return Object.values(UserRole).includes(role as UserRole);
};

export const checkUserRole = (user: UserData, role?: UserRoleType): boolean => {
    const isRole = Object.values(UserRole).includes(role as UserRole);

    if(!isRole || user.role != role)
    {
        return false;
    }

    return true;
}