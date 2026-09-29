import { UserRoleType } from "@app-types/user/role.types";

/** Espelha a regra já aplicada no client durante a criação do evento. */
export const userCanBeEventOrganizer = (role: UserRoleType | undefined | null): boolean =>
  role === "administrador" || role === "gerente";
