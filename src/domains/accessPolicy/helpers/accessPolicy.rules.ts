import { APP_ROLE_KEYS, UserRoleType } from "@app-types/user/role.types";
import { APP_USER_STATUS_ENUM } from "@enums/appUserStatus";
import { AppUserStatus } from "@app-types/user/user.types";
import { IAccessPolicy } from "../models/accessPolicy.model.types";

export type AccessPolicyRules = Pick<
  IAccessPolicy,
  "extraDomains" | "signUpRequired" | "signInRequired" | "approvalRequired"
>;

export type AccessAction = "signUp" | "signIn";

/** Único lugar com o fallback do domínio institucional padrão. */
export const getDefaultInstitutionalDomain = (): string =>
  (process.env.DEFAULT_INSTITUTIONAL_DOMAIN || "unisanta.br").trim().toLowerCase();

/** Padrão: tudo liberado, exceto a aprovação de administrador (obrigatória). */
export const DEFAULT_ACCESS_POLICY: AccessPolicyRules = {
  extraDomains: [],
  signUpRequired: [],
  signInRequired: [],
  approvalRequired: ["administrador"],
};

export const normalizeDomain = (domain: string): string =>
  domain.trim().toLowerCase().replace(/^@+/, "");

const uniqueRoles = (roles: UserRoleType[]): UserRoleType[] =>
  APP_ROLE_KEYS.filter((role) => roles.includes(role));

/** Garante as invariantes: domínios limpos sem o padrão, entrar ⇒ criar conta, admin sempre com aprovação. */
export const normalizePolicy = (policy: AccessPolicyRules): AccessPolicyRules => {
  const defaultDomain = getDefaultInstitutionalDomain();
  const extraDomains = [...new Set(policy.extraDomains.map(normalizeDomain))].filter(
    (domain) => domain && domain !== defaultDomain,
  );
  const signInRequired = uniqueRoles(policy.signInRequired);

  return {
    extraDomains,
    signInRequired,
    signUpRequired: uniqueRoles([...policy.signUpRequired, ...signInRequired]),
    approvalRequired: uniqueRoles([...policy.approvalRequired, "administrador"]),
  };
};

export const institutionalDomains = (policy: AccessPolicyRules): string[] => [
  getDefaultInstitutionalDomain(),
  ...policy.extraDomains,
];

/** Comparação exata do domínio: `aluno.unisanta.br` não conta como `unisanta.br`. */
export const isInstitutional = (email: string, policy: AccessPolicyRules): boolean => {
  const domain = email.split("@")[1]?.trim().toLowerCase();
  return !!domain && institutionalDomains(policy).includes(domain);
};

export const requiresInstitutionalFor = (
  action: AccessAction,
  role: UserRoleType,
  policy: AccessPolicyRules,
): boolean =>
  (action === "signUp" ? policy.signUpRequired : policy.signInRequired).includes(role);

/** `true` quando o e-mail pode executar a ação com esse cargo. */
export const canAccess = (
  action: AccessAction,
  email: string,
  role: UserRoleType,
  policy: AccessPolicyRules,
): boolean => !requiresInstitutionalFor(action, role, policy) || isInstitutional(email, policy);

/** Status da conta na criação: externa em cargo com aprovação exigida → aguardando aprovação. */
export const resolveInitialStatus = (
  email: string,
  role: UserRoleType,
  policy: AccessPolicyRules,
): AppUserStatus =>
  !isInstitutional(email, policy) && policy.approvalRequired.includes(role)
    ? APP_USER_STATUS_ENUM.AWAITING_APPROVAL
    : APP_USER_STATUS_ENUM.ACTIVE;
