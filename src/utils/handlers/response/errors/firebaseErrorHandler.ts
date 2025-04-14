import { BadRequestError, InternalServerError, UnprocessableEntityError } from "../../../errors";


// Função que interpreta erros do Firebase e converte para nossos erros customizados
export function handleFirebaseError(error: unknown) {
    if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof (error as any).code === "string"
    ) {
        const code = (error as any).code;

        switch (code) {
            case "auth/email-already-exists":
                throw new UnprocessableEntityError("Esse e-mail já está em uso.");
            case "auth/invalid-email":
                throw new BadRequestError("E-mail inválido.");
            case "auth/invalid-password":
                throw new BadRequestError("Senha inválida.");
            case "auth/user-not-found":
                // Talvez você nem queira lançar, apenas deixar passar
                throw new BadRequestError("Usuário não encontrado.");
            default:
                console.error("Erro não tratado do Firebase:", code);
                throw new InternalServerError("Erro inesperado na autenticação.");
        }
    }

    // Se não for um erro do Firebase, lança erro genérico
    throw new InternalServerError("Erro desconhecido ao interagir com o Firebase.");
}