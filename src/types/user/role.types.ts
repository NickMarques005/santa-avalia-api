export const APP_ROLE_KEYS = ["administrador", "avaliador", "gerente"] as const;

export type AppRoles = (typeof APP_ROLE_KEYS)[number];
export type UserRoleType = AppRoles;

export const ROLE_LABELS: Record<AppRoles, string> = {
  administrador: "Administrador",
  avaliador: "Avaliador",
  gerente: "Gerente",
};
