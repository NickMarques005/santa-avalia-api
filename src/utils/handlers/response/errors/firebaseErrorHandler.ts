import {
  BadRequestError,
  InternalServerError,
  UnauthorizedError,
  UnprocessableEntityError,
} from "../../../errors";

// Função que interpreta erros do Firebase e converte para nossos erros customizados
// Sempre lança (nunca retorna normalmente) — anotado `never` para que o TypeScript
// entenda que o código após uma chamada a esta função é inalcançável.
export function handleFirebaseError(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as any).code === "string"
  ) {
    const code = (error as any).code;

    switch (code) {
      case "auth/email-already-exists":
      case "auth/uid-already-exists":
        throw new UnprocessableEntityError(
          "Esse e-mail ou UID já está em uso.",
        );
      case "auth/invalid-email":
        throw new BadRequestError("E-mail inválido.");
      case "auth/invalid-password":
        throw new BadRequestError("Senha inválida.");
      case "auth/user-not-found":
        throw new BadRequestError("Usuário não encontrado.");
      case "auth/id-token-expired":
      case "auth/session-cookie-expired":
        throw new UnauthorizedError("Sessão expirada. Faça login novamente.");
      case "auth/invalid-id-token":
        throw new UnauthorizedError("Seu token de sessão é inválido.");
      default:
        console.error("Erro não tratado do Firebase:", code);
        throw new InternalServerError(
          "Erro inesperado na autenticação. Tente novamente",
        );
    }
  }

  console.error(error);

  // Se não for um erro do Firebase, lança erro genérico
  throw new InternalServerError(
    "Erro desconhecido ao interagir com o Firebase.",
  );
}
