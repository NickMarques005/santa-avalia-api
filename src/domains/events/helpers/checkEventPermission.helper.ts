import { AcademicEvent } from "@app-types/features/event/event.types";
import { EventPermissionKey } from "@app-types/features/event/event.permissions.types";

/**
 * Único lugar onde a lógica de permissão de evento vive.
 * Middlewares e services chamam este helper — nunca reimplementam a lógica.
 *
 * @param event - evento já populado com members (cada member tem uid e role)
 * @param userId - Firebase UID do usuário sendo verificado
 * @param permission - chave de permissão a verificar
 */
/**
 * Monta o mínimo que `checkEventPermission` lê a partir de um evento cru (lean) com `memberIds` populado
 * (`_id uid role`), `organizerIds` e `settings.roles` — mesma regra do `loadEvent`. O documento não tem `members`.
 */
export const toPermissionEvent = (doc: any): AcademicEvent => {
  const organizerIds = new Set<string>((doc.organizerIds ?? []).map((id: unknown) => String(id)));
  const members = (doc.memberIds ?? []).map((member: any) => ({
    id: String(member._id),
    uid: member.uid ?? "",
    role: member.role ?? "",
    isOrganizer: organizerIds.has(String(member._id)),
  }));
  return { members, settings: doc.settings } as unknown as AcademicEvent;
};

export function checkEventPermission(
  event: AcademicEvent,
  userId: string,
  permission: EventPermissionKey
): boolean {
  const member = event.members?.find((m) => m.uid === userId);
  if (member?.isOrganizer) return true;
  if (!member?.role) return false;
  const rolePerms = event.settings?.roles?.[member.role];
  return rolePerms?.[permission] === true;
}
