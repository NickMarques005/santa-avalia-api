import { AcademicEventModel } from "@domains/events/models/event.model";
import { toPermissionEvent } from "@domains/events/helpers/checkEventPermission.helper";
import { canEditEventForms } from "./formEditorRole.helper";

type EditableFormLike = { type?: string | null; ownerId?: unknown; eventId?: unknown };

/**
 * Quem pode editar o conteúdo de um formulário (abrir revisão, puxar a versão nova para uma apresentação):
 * - `single` (biblioteca): o dono;
 * - `event`: quem tem `canManageResources` no evento e cargo de Gerente ou acima;
 * - `presentation` (cópia): ninguém — só os serviços da apresentação ajustam a cópia.
 * `uid` = Firebase UID; `userId` = _id do usuário no Mongo.
 */
export const canEditForm = async (form: EditableFormLike, user: { uid: string; userId: string }): Promise<boolean> => {
  if (form.type === "single") return !!form.ownerId && String(form.ownerId) === user.userId;
  if (form.type !== "event" || !form.eventId) return false;

  const event = await AcademicEventModel.findById(form.eventId)
    .select({ memberIds: 1, organizerIds: 1, "settings.roles": 1, isDeleted: 1 })
    .populate({ path: "memberIds", select: "_id uid role" })
    .lean()
    .exec();
  if (!event || (event as { isDeleted?: boolean }).isDeleted === true) return false;
  return canEditEventForms(toPermissionEvent(event), user.uid);
};
