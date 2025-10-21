import { UserRole } from "../../enums/userRole";
import { findUserByEmailAndRole } from "../../domains/users/repositories/user.repository";
import { UserRoleType } from "../../types/user/role.types";
import { UserData } from "../../types/user/user.types";

// Verificação de papél do usuário
export const verifyRole = (role?: string): role is UserRoleType => {
    return Object.values(UserRole).includes(role as UserRole);
};

export const checkUserRole = async (user: UserData, role?: UserRoleType): Promise<boolean> => {
    const isRole = Object.values(UserRole).includes(role as UserRole);

    if (!isRole || user.role != role) {
        return false;
    }

    const userFound = await findUserByEmailAndRole(user.email, role);

    if (!userFound) {
        return false;
    }

    return true;
}

export const validateInstitutionalUser = (email: string, role: UserRoleType): boolean => {
    if (role === "administrador" || role === "gerente") {
        const domain = email.split('@')[1];
        if (domain !== "unisanta.br") {
            return false
        }
    }

    return true;
}