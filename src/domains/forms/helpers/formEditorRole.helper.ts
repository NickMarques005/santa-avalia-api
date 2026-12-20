import { checkRoleMiddleware } from "@middlewares/checkRole.middleware";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import type { AcademicEvent } from "@app-types/features/event/event.types";
import type { UserRoleType } from "@app-types/user/role.types";

/**
 * Cargos que mexem em formulários. O Avaliador só lê, mesmo com `canManageResources` no evento (preset Aberto):
 * para editar formulários ele precisa pedir a mudança de cargo para Gerente ou acima.
 */
export const FORM_EDITOR_ROLES: UserRoleType[] = ["gerente", "administrador"];

export const requireFormEditorRole = checkRoleMiddleware(FORM_EDITOR_ROLES);

/** Edita os formulários deste evento: cargo de editor + `canManageResources` no evento. */
export const canEditEventForms = (event: AcademicEvent, uid: string): boolean => {
  const member = event.members?.find((m) => m.uid === uid);
  return !!member && FORM_EDITOR_ROLES.includes(member.role as UserRoleType) && checkEventPermission(event, uid, "canManageResources");
};
