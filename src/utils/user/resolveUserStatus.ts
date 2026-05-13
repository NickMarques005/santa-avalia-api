
import { AppUserStatus } from "@app-types/user/user.types";
import { isInstitutionalEmail } from "./verifyRole";
import { APP_USER_STATUS_ENUM } from "@enums/appUserStatus";

/**
 * Resolve o status da conta após a verificação de e-mail.
 *
 * A decisão é baseada exclusivamente no domínio do e-mail, independente do cargo:
 * - E-mail institucional (@unisanta.br ou domínio configurado) → "active"
 * - E-mail externo (qualquer outro domínio) → "awaiting_approval"
 *
 * Aplicável tanto no fluxo email/senha (verifyAccount) quanto no SSO.
 */
export const resolveUserStatusAfterVerification = (
  email: string
): AppUserStatus => {
  return isInstitutionalEmail(email)
    ? APP_USER_STATUS_ENUM.ACTIVE
    : APP_USER_STATUS_ENUM.AWAITING_APPROVAL;
};