import { ENV } from "@config/environment";
import { firebaseAuthService } from "@resources/firebase";
import { sessionCookies } from "@resources/firebase/services/firebaseAuth.service";
import { UnauthorizedError, BadRequestError } from "@utils/errors";
import axios from "axios";

const FIREBASE_AUTH_REST_BASE_URL = "https://identitytoolkit.googleapis.com/v1";

export const providersService = {
  async getLinkedProviders(uid?: string) {
    if (!uid) throw new UnauthorizedError("Sessão expirada.");

    const { userManagement } = await import(
      "@resources/firebase/services/firebaseAuth.service"
    );
    const userRecord = await userManagement.getUserByUid(uid);
    const providers = userRecord.providerData.map((p) => p.providerId);

    return {
      email: userRecord.email,
      providers,
    };
  },

  async linkProviderWithIdToken(
    sessionUid: string | undefined,
    newIdToken: string
  ) {
    if (!sessionUid) throw new UnauthorizedError("Sessão expirada.");

    const decodedNewIdToken = await firebaseAuthService.customToken.verify(
      newIdToken
    );

    if (decodedNewIdToken.uid !== sessionUid) {
      throw new UnauthorizedError(
        "Token inválido. O usuário não corresponde à sessão."
      );
    }

    return;
  },

  async unlinkProvider(sessionUid: string | undefined, providerId: string) {
    if (!sessionUid) throw new UnauthorizedError("Sessão expirada.");

    return;
  },
};
