import { Types } from "mongoose";
import { checkEventPermission, toPermissionEvent } from "@domains/events/helpers/checkEventPermission.helper";
import { getUserRoleByUid } from "@domains/users/services/userRole.service";
import { findPermissionEventDoc } from "../repositories/publicResults.repository";

/** Gestão das avaliações do evento: organizador, `canManageEvaluations` ou admin global. Membros/papéis nunca saem na resposta. */
export const isEventEvaluationsManager = async (eventId: Types.ObjectId, uid: string): Promise<boolean> => {
  const doc = await findPermissionEventDoc(eventId);
  if (doc && checkEventPermission(toPermissionEvent(doc), uid, "canManageEvaluations")) return true;
  return (await getUserRoleByUid(uid))?.role === "administrador";
};

/** Mesmas regras das rotas de configurações (`canManageSettings`) e de publicar resultados (`canPublish`): sem bypass de admin e nada com o evento arquivado. */
export const findEventManageActions = async (
  eventId: Types.ObjectId,
  uid: string,
): Promise<{ canManageSettings: boolean; canPublish: boolean }> => {
  const doc = await findPermissionEventDoc(eventId);
  if (!doc || (doc as { isArchived?: boolean }).isArchived === true) return { canManageSettings: false, canPublish: false };
  const ev = toPermissionEvent(doc);
  return { canManageSettings: checkEventPermission(ev, uid, "canManageSettings"), canPublish: checkEventPermission(ev, uid, "canPublish") };
};
