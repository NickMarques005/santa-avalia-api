import { customToken, userManagement } from "@resources/firebase/services/firebaseAuth.service";
import { findUserByUidLean } from "@domains/users/repositories/user.repository";
import { UnauthorizedError, BadRequestError, NotFoundError } from "@utils/errors";
import { ProviderId } from "@app-types/provider/provider.types";

const PROVIDER_LABEL: Record<ProviderId, string> = {
  password: "E-mail/Senha",
  "google.com": "Google",
  "microsoft.com": "Microsoft",
};

export const providersService = {
  async getLinkedProviders(uid?: string) {
    if (!uid) throw new UnauthorizedError("Sessão expirada.");

    const userRecord = await userManagement.getUserByUid(uid);
    const providers = userRecord.providerData.map((p) => p.providerId);

    return {
      email: userRecord.email,
      providers,
    };
  },

  /**
   * O vínculo em si acontece no client SDK; aqui validamos o resultado. O provedor
   * precisa ter o MESMO e-mail da conta — se não tiver, é desvinculado na hora
   * (e, no caso de e-mail/senha, o e-mail da conta é restaurado, pois o Firebase o troca ao vincular).
   */
  async linkProviderWithIdToken(
    sessionUid: string | undefined,
    newIdToken: string,
    providerId: ProviderId
  ) {
    if (!sessionUid) throw new UnauthorizedError("Sessão expirada.");

    const decodedNewIdToken = await customToken.verify(newIdToken);

    if (decodedNewIdToken.uid !== sessionUid) {
      throw new UnauthorizedError(
        "Token inválido. O usuário não corresponde à sessão."
      );
    }

    const [userRecord, user] = await Promise.all([
      userManagement.getUserByUid(sessionUid),
      findUserByUidLean(sessionUid),
    ]);
    if (!user) throw new NotFoundError("Usuário não encontrado.");

    const linked = userRecord.providerData.find((p) => p.providerId === providerId);
    if (!linked) throw new BadRequestError("Esse provedor não foi vinculado à sua conta.");

    if (linked.email?.toLowerCase() === user.email.toLowerCase()) return;

    await userManagement.updateUserFields(sessionUid, { providersToUnlink: [providerId] });
    if (userRecord.email?.toLowerCase() !== user.email.toLowerCase()) {
      await userManagement.updateUserFields(sessionUid, { email: user.email });
    }

    throw new BadRequestError(
      `O e-mail desta conta ${PROVIDER_LABEL[providerId]} (${linked.email ?? "não informado"}) é diferente do e-mail da sua conta (${user.email}).`
    );
  },

  async unlinkProvider(sessionUid: string | undefined, providerId: ProviderId) {
    if (!sessionUid) throw new UnauthorizedError("Sessão expirada.");

    const userRecord = await userManagement.getUserByUid(sessionUid);
    const linkedIds = userRecord.providerData.map((p) => p.providerId);

    if (!linkedIds.includes(providerId)) {
      throw new BadRequestError("Esse provedor não está vinculado à sua conta.");
    }
    if (linkedIds.length <= 1) {
      throw new BadRequestError("Você não pode remover seu único método de login.");
    }

    await userManagement.updateUserFields(sessionUid, { providersToUnlink: [providerId] });
  },
};
