import { UserModel } from "../../models/userModel";
import { UserRoleType } from "../../types/user/role";

// Função para achar o usuário de acordo com o e-mail
export const findUserByEmail = async (email: string) => {
    return await UserModel.findOne({ email });
};

// Função para criar um novo usuário
export const createUser = async (userData: {
    name: string;
    email: string;
    role: UserRoleType;
}) => {
    const user = new UserModel(userData);
    return await user.save();
};