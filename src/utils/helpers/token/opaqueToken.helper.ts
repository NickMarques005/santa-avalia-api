import { createHash, randomBytes } from "crypto";

/** SHA-256 do token opaco — é o que vai para o banco; o token em claro nunca é persistido. */
export const hashOpaqueToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Token de link público (relatório compartilhado, convite de avaliador externo): 32 bytes aleatórios em hex. */
export const generateOpaqueToken = () => {
    const token = randomBytes(32).toString("hex");
    return { token, tokenHash: hashOpaqueToken(token) };
};
