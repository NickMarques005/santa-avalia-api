import { Form } from "@app-types/features/form/form.types";
import { FormRepository } from "../repositories/form.repository";
import { ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { isEventClosedStatus } from "@domains/projects/helpers/projectStatus.helper";
import { loadPresentationForActor } from "@domains/presentations/helpers/presentationAccess.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { isEventMember } from "@domains/events/repositories/eventMembers.repository";
import { findEventByIdSelect } from "@domains/events/repositories/eventCore.repository";
import { canEditForm } from "../helpers/canEditForm.helper";
import { findPresentationLinkByForm } from "@domains/presentations/repositories/presentationProject.repository";
import { enrichWithProjects, fmt } from "./form.shared";

export const getFormByIdService = async (id: string): Promise<Form> => {
  const found = await FormRepository.findById(id);
  if (!found) throw new NotFoundError("Formulário não encontrado.");
  return fmt(found);
};

/**
 * Escrita pelas rotas `/forms/:id` (editar/publicar/arquivar/restaurar/duplicar/deletar/aplicar template). Vale para
 * TODO tipo — o builder salva forms de evento por aqui também: `single` → dono; `event` → `canManageResources` no
 * evento; cópia de apresentação → ninguém (só os serviços da apresentação a ajustam). Ver `canEditForm`.
 */
export const assertCanEditForm = async (
  formId: string,
  requesterUid: string,
): Promise<Form> => {
  const form = await getFormByIdService(formId);
  const requesterOid = await resolveUserObjectId(requesterUid);
  if (!requesterOid || !(await canEditForm(form, { uid: requesterUid, userId: String(requesterOid) }))) {
    throw new ForbiddenError(
      form.type === "presentation"
        ? "Este formulário é a cópia usada numa apresentação — edite o original na biblioteca."
        : "Você não tem permissão para editar este formulário.",
    );
  }
  return form;
};

/**
 * Rotas genéricas `/forms/:id/*` com form de evento: mesma trava do `requireEventOpen` das rotas do evento —
 * evento encerrado/cancelado não aceita mudança nos formulários (sem isso, a rota genérica pulava a regra).
 */
export const assertFormEventOpen = async (form: Pick<Form, "type" | "eventId">): Promise<void> => {
  if (form.type !== "event" || !form.eventId) return;
  const event = await findEventByIdSelect(form.eventId, "status");
  const status = (event as { status?: string } | null)?.status;
  if (isEventClosedStatus(status)) {
    const reason = status === "cancelled" ? "cancelado" : "encerrado";
    throw new ConflictError(`O evento foi ${reason} — não é possível alterar projetos, formulários ou disciplinas.`, "EVENT_CLOSED");
  }
};

/**
 * Leitura de form `single` com visibilidade — dono sempre acessa (qualquer
 * status). Um form `public`/`unlisted` só pode ser lido por outro autenticado
 * se também estiver `status: "published"` (modo somente-leitura, gate de
 * ações fica a cargo do frontend/dos demais endpoints) — rascunho de outro
 * dono nunca é retornado aqui, mesmo já marcado `public`/`unlisted` (autor
 * pode ter setado a visibilidade antes de publicar). `private` (ou
 * visibility ausente), rascunho de outro dono, e não-dono: 404, não 403 —
 * não vazamos a existência do form, mesmo padrão de `assertTemplatePermission`
 * (view). Form `event`: só membro do evento (mesma regra do Yjs). Cópia de apresentação: só quem vê a
 * apresentação (criador, participante, admin). Fora disso, 404 também.
 */
export const assertFormViewAccess = async (
  formId: string,
  requesterUid: string,
): Promise<Form> => {
  const form = await getFormByIdService(formId);
  const requesterOid = await resolveUserObjectId(requesterUid);

  if (form.type === "event") {
    const isMember =
      !!requesterOid &&
      !!form.eventId &&
      (await isEventMember(form.eventId, requesterOid));
    if (!isMember) throw new NotFoundError("Formulário não encontrado.");
    const [enriched] = await enrichWithProjects([form]);
    return enriched;
  }

  if (form.type === "presentation") {
    const link = await findPresentationLinkByForm(form.id);
    if (!link) throw new NotFoundError("Formulário não encontrado.");
    try {
      await loadPresentationForActor(requesterUid, String(link.presentationId), "view");
    } catch {
      throw new NotFoundError("Formulário não encontrado.");
    }
    return form;
  }

  const isOwner = !!requesterOid && form.ownerId === String(requesterOid);
  if (isOwner) return form;

  const isPublicallyReadable =
    !!form.settings?.visibility && form.settings.visibility !== "private" && form.status === "published";
  if (isPublicallyReadable) return form;

  throw new NotFoundError("Formulário não encontrado.");
};

/**
 * Forms `event` só podem ser lidos/editados a partir do próprio evento a que
 * pertencem — sem isso, um organizador com `canManageResources` no evento A
 * poderia mexer num form do evento B só sabendo o id.
 */
export const assertEventFormOwnership = async (formId: string, eventId: string): Promise<Form> => {
  const form = await getFormByIdService(formId);
  if (form.type !== "event" || form.eventId !== eventId) {
    throw new NotFoundError("Formulário não encontrado neste evento.");
  }
  return form;
};

/**
 * Origem válida de duplicação:
 * form `event` do MESMO evento (duplicação lateral), OU form `single` cujo
 * dono é quem está duplicando (promoção pessoal → evento). Nunca um form
 * `event` de outro evento, nem um `single` de outro usuário.
 */
export const assertValidDuplicateSource = async (
  formId: string,
  eventId: string,
  requesterUid: string,
): Promise<Form> => {
  const form = await getFormByIdService(formId);
  if (form.type === "event" && form.eventId === eventId) return form;
  if (form.type === "single") {
    const requesterOid = await resolveUserObjectId(requesterUid);
    if (requesterOid && form.ownerId === String(requesterOid)) return form;
  }
  throw new NotFoundError("Formulário de origem não encontrado neste contexto.");
};
