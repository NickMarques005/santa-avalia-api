import { ConflictError, NotFoundError } from "@utils/errors";
import { LEGAL_VERSIONS } from "../constants/legalVersions";
import { acceptLegalByUid } from "../repositories/user.repository";

export const legalService = {
  /** Registra o aceite. Só vale para a versão vigente — evita aceitar um texto que já foi substituído. */
  async accept(uid: string, input: { termsVersion: string; privacyVersion: string }) {
    if (input.termsVersion !== LEGAL_VERSIONS.terms || input.privacyVersion !== LEGAL_VERSIONS.privacy) {
      throw new ConflictError("Os documentos foram atualizados. Recarregue a página para ler a versão atual.");
    }

    const user = await acceptLegalByUid(uid, input);
    if (!user) throw new NotFoundError("Usuário não encontrado.");
    return user.legal ?? null;
  },
};
