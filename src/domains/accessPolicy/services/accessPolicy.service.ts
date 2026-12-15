import { UserRoleType, ROLE_LABELS } from "@app-types/user/role.types";
import { AppUserStatus } from "@app-types/user/user.types";
import { ForbiddenError } from "@utils/errors";
import { getOrCreateAccessPolicy, replaceAccessPolicy } from "../repositories/accessPolicy.repository";
import {
  AccessAction,
  AccessPolicyRules,
  canAccess,
  getDefaultInstitutionalDomain,
  institutionalDomains,
  isInstitutional,
  normalizePolicy,
  resolveInitialStatus,
} from "../helpers/accessPolicy.rules";

export interface AccessPolicyResponse extends AccessPolicyRules {
  defaultDomain: string;
  updatedAt: string | null;
}

/** Visão pública (auth/front): sem a parte de aprovação. */
export interface PublicAccessPolicyResponse {
  domains: string[];
  signUpRequired: UserRoleType[];
  signInRequired: UserRoleType[];
}

// Lida a cada login: cache curto em memória, limpo no update (o Redis é descartável no projeto).
const CACHE_TTL_MS = 60_000;
let cache: { at: number; value: AccessPolicyResponse } | null = null;

const toResponse = (doc: AccessPolicyRules & { updatedAt?: Date }): AccessPolicyResponse => ({
  defaultDomain: getDefaultInstitutionalDomain(),
  ...normalizePolicy(doc),
  updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
});

const getPolicy = async (): Promise<AccessPolicyResponse> => {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
  const value = toResponse(await getOrCreateAccessPolicy());
  cache = { at: Date.now(), value };
  return value;
};

const updatePolicy = async (
  input: AccessPolicyRules,
  updatedBy: string | null,
): Promise<AccessPolicyResponse> => {
  const value = toResponse(await replaceAccessPolicy(normalizePolicy(input), updatedBy));
  cache = { at: Date.now(), value };
  return value;
};

const getPublicPolicy = async (): Promise<PublicAccessPolicyResponse> => {
  const policy = await getPolicy();
  return {
    domains: institutionalDomains(policy),
    signUpRequired: policy.signUpRequired,
    signInRequired: policy.signInRequired,
  };
};

const assertCan = async (action: AccessAction, email: string, role: UserRoleType): Promise<void> => {
  const policy = await getPolicy();
  if (canAccess(action, email, role, policy)) return;

  const domains = institutionalDomains(policy).map((d) => `@${d}`).join(", ");
  const verb = action === "signUp" ? "criar conta" : "entrar";
  throw new ForbiddenError(
    `Para ${verb} como ${ROLE_LABELS[role]}, use um e-mail institucional (${domains}).`,
    "INSTITUTIONAL_EMAIL_REQUIRED",
  );
};

export const accessPolicyService = {
  getPolicy,
  getPublicPolicy,
  updatePolicy,
  assertCanSignUp: (email: string, role: UserRoleType) => assertCan("signUp", email, role),
  assertCanSignIn: (email: string, role: UserRoleType) => assertCan("signIn", email, role),
  resolveInitialStatus: async (email: string, role: UserRoleType): Promise<AppUserStatus> =>
    resolveInitialStatus(email, role, await getPolicy()),
  isInstitutional: async (email: string): Promise<boolean> => isInstitutional(email, await getPolicy()),
};
