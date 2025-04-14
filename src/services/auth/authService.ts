import * as userRepository from "../../repositories/user/userRepository";
import { firebaseAuthService } from "../../resources/firebase";
import { UserCredentials } from "../../types/user/credentials";
import { BadRequestError, InternalServerError, UnprocessableEntityError } from "../../utils/errors";
import { handleFirebaseError } from "../../utils/handlers/response/errors/firebaseErrorHandler";

const signUpUser = async (credentials: UserCredentials) => {
    const { name, email, password, role } = credentials;

    const existingUser = await userRepository.findUserByEmail(email);

    if (existingUser) {
        throw new UnprocessableEntityError("Esse E-mail já está em uso!");
    }

    // Verificar no Firebase se o e-mail já está registrado
    try {
        await firebaseAuthService.getUserByEmail(email); // Método para verificar o e-mail no Firebase
        throw new BadRequestError("Esse E-mail já está registrado no Firebase!");
    } catch (error) {
        const code = (error as any).code;
        if(code != 'auth/user-not-found')
        {
            handleFirebaseError(error);
        }
        else{
            console.log("* O E-mail não está armazenado no projeto firebase. Pronto para cadastrar novo usuário! *");
        }
    }

    // Criar o usuário no Firebase
    let firebaseUser;
    try {
        firebaseUser = await firebaseAuthService.createUser(email, password);  // Chama o serviço Firebase para criar o usuário
    } catch (error) {
        const responseError = error as Error;
        console.error("Houve um erro inesperado na criação de usuário Firebase: ", responseError);
        handleFirebaseError(error);
    }

    // Criação do usuário no banco de dados do Santa Avalia
    const newUser = await userRepository.createUser({
        name,
        email,
        role,
    });

    console.log("Usuário criado com sucesso!");

    return newUser;
};

const signInUser = async (email: string, password: string) => {
    const user = await userRepository.findUserByEmail(email);

    if (!user) {
        throw new Error("Usuário não encontrado.");
    }

    // Aqui você faria verificação de senha com bcrypt ou outro hash
    const isPasswordCorrect = password == "";

    if (!isPasswordCorrect) {
        throw new Error("Senha inválida.");
    }

    return user;
};

export const authService = {
    signUpUser,
    signInUser
}