import { DecodedIdToken } from "firebase-admin/lib/auth/token-verifier";
import { firebaseAuth } from "../config/firebase.config";
import { UpdateRequest } from "firebase-admin/lib/auth/auth-config";

/**
 * Serviços relacionados à --gestão de usuários-- no Firebase Auth.
 * Inclui criação, recuperação, atualização e exclusão de usuários.
 */
export const userManagement = {
  /**
   * Cria um novo usuário no Firebase Auth com e-mail e senha.
   * @param email - E-mail do novo usuário
   * @param password - Senha do novo usuário
   * @returns Objeto do tipo `UserRecord`
   */
  async createUser(email: string, password: string) {
    return await firebaseAuth().createUser({ email, password });
  },

  /**
   * Recupera dados de um usuário pelo UID.
   * @param uid - ID único do usuário
   * @returns Objeto do tipo `UserRecord`
   */
  async getUserByUid(uid: string) {
    return await firebaseAuth().getUser(uid);
  },

  /**
   * Recupera dados de um usuário pelo e-mail.
   * @param email - E-mail do usuário
   * @returns Objeto do tipo `UserRecord`
   */
  async getUserByEmail(email: string) {
    return await firebaseAuth().getUserByEmail(email);
  },

  /**
   * Atualiza o e-mail e/ou senha de um usuário.
   * @param uid - ID do usuário
   * @param email - Novo e-mail (opcional)
   * @param password - Nova senha (opcional)
   * @returns Objeto atualizado do tipo `UserRecord`
   */
  async updateUser(uid: string, email?: string, password?: string) {
    return await firebaseAuth().updateUser(uid, { email, password });
  },

  /**
   * Atualiza campos específicos de um usuário no Firebase Auth.
   * @param uid - ID do usuário
   * @param data - Objeto parcial contendo os campos a serem atualizados
   * @returns Objeto atualizado do tipo `UserRecord`
   */
  async updateUserFields(uid: string, data: UpdateRequest) {
    return await firebaseAuth().updateUser(uid, data);
  },

  /**
   * Exclui permanentemente um usuário do Firebase Auth.
   * @param uid - ID do usuário
   */
  async deleteUser(uid: string) {
    await firebaseAuth().deleteUser(uid);
    console.log("Usuário deletado com sucesso do Firebase");
  },

  /**
   * Desativa um usuário no Firebase Auth (soft delete).
   * - Define `disabled: true`
   * - Revoga tokens ativos
   */
  async softDeleteUser(uid: string) {
    try {
      await firebaseAuth().updateUser(uid, { disabled: true });
      await firebaseAuth().revokeRefreshTokens(uid);
      console.log(`Usuário ${uid} desativado no Firebase`);
    } catch (err) {
      console.error("(softDeleteUser) Falha ao desativar usuário:", err);
      throw err;
    }
  },

  /**
 * Reativa um usuário no Firebase Auth.
 * - Define `disabled: false`
 * - Remove marcações locais de soft delete, se aplicável (em outro serviço)
 */
async reactivateUser(uid: string) {
  try {
    await firebaseAuth().updateUser(uid, { disabled: false });
    console.log(`Usuário ${uid} reativado no Firebase`);
  } catch (err) {
    console.error("(reactivateUser) Falha ao reativar usuário:", err);
    throw err;
  }
}
};

/**
 * Serviços relacionados à --autenticação via token personalizado--.
 */
export const customToken = {
  /**
   * Gera um token personalizado para autenticar um usuário via client SDK.
   * @param uid - ID do usuário
   * @returns Token JWT customizado
   */
  async generate(uid: string) {
    return await firebaseAuth().createCustomToken(uid);
  },

  async verify(idToken: string) {
    const decodedToken: DecodedIdToken = await firebaseAuth().verifyIdToken(
      idToken
    );
    return decodedToken;
  },
};

/**
 * Serviços relacionados à --gestão de sessão com cookies seguros--.
 */
export const sessionCookies = {
  /**
   * Cria um cookie de sessão com base em um Firebase ID Token.
   * @param idToken - Token gerado pelo client Firebase SDK
   * @param expiresIn - Duração da sessão em milissegundos
   * @returns Cookie de sessão válido para autenticação
   */
  createSessionCookie(idToken: string, expiresIn: number) {
    return firebaseAuth().createSessionCookie(idToken, { expiresIn });
  },

  /**
   * Verifica a validade e integridade de um cookie de sessão.
   * @param sessionCookie - Cookie recebido do cliente
   * @returns Decodificação do token com claims do usuário
   */
  verifySessionCookie(sessionCookie: string) {
    return firebaseAuth().verifySessionCookie(sessionCookie, true); // `true` para checar revogação
  },

  /**
   * Revoga todos os tokens de sessão ativos de um usuário (logout global).
   * @param uid - ID do usuário
   */
  revokeRefreshTokens(uid: string) {
    return firebaseAuth().revokeRefreshTokens(uid);
  },
};
