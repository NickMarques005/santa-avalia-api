export const APP_ROLE_KEYS = ["administrador", "avaliador", "gerente"] as const;

export type AppRoles = (typeof APP_ROLE_KEYS)[number];
export type UserRoleType = AppRoles;

export const ROLE_LABELS: Record<AppRoles, string> = {
  administrador: "Administrador",
  avaliador: "Avaliador",
  gerente: "Gerente",
};

/**
 * Cargos que exigem e-mail institucional para criar conta.
 * Avaliadores podem se cadastrar com qualquer domínio.
 */
export const rolesRestrictedFromSignUp: UserRoleType[] = [
  "administrador",
  "gerente",
];

/**
 * Cargos que exigem e-mail institucional para fazer login.
 * Avaliadores podem autenticar com qualquer domínio.
 */
export const rolesRestrictedFromSignIn: UserRoleType[] = [
  "administrador",
  "gerente",
];
