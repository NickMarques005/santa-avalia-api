import { Form } from "@app-types/features/form/form.types";
import { FormRepository } from "../repositories/form.repository";
import { BadRequestError, NotFoundError } from "@utils/errors";
import { assertCanEditForm } from "./formAccess.service";
import { enrichWithCreatedBy, fmt, generateViewToken } from "./form.shared";

/**
 * Link de visualização — só forms `type:"single"`. Get-or-create:
 * se já existe `viewToken`, retorna o mesmo (idempotente); senão gera e persiste.
 */
export const getOrCreateViewLinkService = async (id: string, requesterUid: string): Promise<string> => {
  const form = await assertCanEditForm(id, requesterUid);
  if (form.type !== "single") {
    throw new BadRequestError("Link de visualização só é suportado para formulários individuais.");
  }
  if (form.viewToken) return form.viewToken;

  const viewToken = generateViewToken();
  const updated = await FormRepository.updateById(id, { viewToken });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  return viewToken;
};

/** Sempre gera um token novo, mesmo se já existir um (invalida o link anterior). */
export const regenerateViewLinkService = async (id: string, requesterUid: string): Promise<string> => {
  const form = await assertCanEditForm(id, requesterUid);
  if (form.type !== "single") {
    throw new BadRequestError("Link de visualização só é suportado para formulários individuais.");
  }
  const viewToken = generateViewToken();
  const updated = await FormRepository.updateById(id, { viewToken });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  return viewToken;
};

export const revokeViewLinkService = async (id: string, requesterUid: string): Promise<void> => {
  await assertCanEditForm(id, requesterUid);
  const updated = await FormRepository.unsetViewToken(id);
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
};

/** Resolve um form pelo `viewToken` — qualquer status, autenticado, sem checar dono. */
export const getFormByViewTokenService = async (viewToken: string): Promise<Form> => {
  const found = await FormRepository.findByViewToken(viewToken);
  if (!found) throw new NotFoundError("Link de visualização não encontrado.");
  const [enriched] = await enrichWithCreatedBy([fmt(found) as Form & { createdBy?: string | null }]);
  return enriched as Form;
};
