import { FormTemplateRepository } from "../repositories/form-template.repository";
import { FormRepository } from "@domains/forms/repositories/form.repository";
import { FormTemplate } from "@app-types/features/formTemplate/formTemplate.types";
import { TemplateVisibility } from "@app-types/features/template/template.types";
import { Form, FormTheme } from "@app-types/features/form/form.types";
import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { assertTemplatePermission } from "@domains/templates/shared/templatePermission.helper";
import { normalizeFormSettings } from "@domains/forms/helpers/normalizeFormSettings";
import { DEFAULT_FORM_SETTINGS } from "@domains/forms/helpers/defaultFormSettings";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import { fmt as fmtForm } from "@domains/forms/services/form.services";
import { referenceSectionImages, referenceSingleImage } from "@domains/forms/helpers/syncSectionImages.helper";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { extractImageIdsFromDocument } from "@domains/assets/helpers/extractImageIdsFromDocument.helper";
import { decrementAssetReference } from "@domains/assets/services/asset.service";
import { IFormSection } from "@app-types/models/form.model.types";
import { Types } from "mongoose";

// FormTemplate.formSnapshot segue o mesmo padrão de Form.formSnapshot (url +
// imageId) — nunca gerado pelo próprio template, só REFERENCIADO do form de
// origem (promoteFormToTemplateService) ou do template original
// (duplicateFormTemplateService), com reference_count incrementado (ver
// referenceSingleImage). `formSnapshotUrl` é derivado na leitura, igual Form.
const fmt = createEntityFormatter<FormTemplate>(withFormSnapshotUrl);

/** `ownerId` do template já é o _id do Mongo (string) — resolve o ator (Firebase UID) pra comparar de igual pra igual. */
const resolveActorId = async (uid?: string | null): Promise<string | null> => {
  const oid = await resolveUserObjectId(uid);
  return oid ? String(oid) : null;
};

type CreateOpts = {
  title: string;
  description?: string;
  tags?: string[];
  ownerId?: string | null;
  theme?: FormTheme;
  /** Parcial por contrato do frontend — normalizado (merge com defaults) aqui, igual createFormService. */
  settings?: unknown;
};

/** Sempre nasce `personal` — promover a `shared`/`global` é uma edição feita separadamente (ver setVisibilityService). */
export const createFormTemplateService = async (opts: CreateOpts): Promise<FormTemplate> => {
  const ownerOid = await resolveUserObjectId(opts.ownerId);
  const created = await FormTemplateRepository.create({
    title: opts.title,
    description: opts.description ?? "",
    sections: [],
    theme: opts.theme,
    settings: normalizeFormSettings(opts.settings),
    templateType: "form",
    visibility: "personal",
    ownerId: ownerOid,
    tags: opts.tags ?? [],
    usageCount: 0,
    createdBy: ownerOid,
  });
  return fmt(created);
};

/**
 * Promove um form existente (tipicamente `single`) a template pessoal —
 * snapshot independente de title/description/sections. O form original não
 * é alterado nem passa a referenciar o template criado.
 */
export const promoteFormToTemplateService = async (
  formId: string,
  ownerId: string,
): Promise<FormTemplate> => {
  const form = await FormRepository.findByIdLean(formId);
  if (!form) throw new NotFoundError("Formulário não encontrado.");

  // Mesma regra do RDN pra "copiar form como origem": qualquer status serve,
  // menos archived (formulário encerrado não deve gerar novo ponto de partida).
  if (form.status === "archived") {
    throw new BadRequestError("Não é possível criar um template a partir de um formulário arquivado.");
  }

  const ownerOid = await resolveUserObjectId(ownerId);
  // Referencia (não clona mais) as imagens de `sections` — o template aponta
  // pros mesmos `imageId`s do form de origem, com `reference_count`
  // incrementado (ver AssetService); excluir de um lado só decrementa a
  // contagem, nunca apaga o Cloudinary enquanto o outro lado referenciar.
  const duplicatedSections = await referenceSectionImages(form.sections as IFormSection[] | undefined);
  // Mesma lógica pro formSnapshot (thumbnail do form): template não gera
  // captura própria, herda a referência do form de origem (se existir).
  const referencedSnapshot = await referenceSingleImage(form.formSnapshot, "form-screenshot");
  const created = await FormTemplateRepository.create({
    title: form.title,
    description: form.description ?? "",
    sections: duplicatedSections,
    theme: form.theme,
    settings: form.settings,
    templateType: "form",
    visibility: "personal",
    ownerId: ownerOid,
    usageCount: 0,
    createdBy: ownerOid,
    formSnapshot: referencedSnapshot,
  });
  return fmt(created);
};

export const listFormTemplatesService = async ({
  search = "",
  tags,
  requesterId = null,
  isAdmin = false,
  includeArchived = false,
  ownership,
  sort,
  page = 1,
  limit = 20,
}: {
  search?: string;
  tags?: string[] | null;
  requesterId?: string | null;
  isAdmin?: boolean;
  includeArchived?: boolean;
  ownership?: "mine" | "all" | null;
  sort?: string | null;
  page?: number;
  limit?: number;
}) => {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const safePage = Math.max(1, page);
  const skip = (safePage - 1) * safeLimit;

  const requesterOidStr = await resolveActorId(requesterId);
  const sharedFindOpts = { search, tags, requesterId: requesterOidStr, isAdmin, includeArchived };

  const [rawItems, total, allCount, mineCount] = await Promise.all([
    FormTemplateRepository.findPaged({ ...sharedFindOpts, ownership, sort, skip, limit: safeLimit }),
    FormTemplateRepository.count({ ...sharedFindOpts, ownership }),
    // contadores pros pills "Todos"/"Meus templates" — sempre calculados nos
    // dois escopos, independente do `ownership` pedido nesta chamada, mesmo
    // padrão de listTemplatesService (template-discipline.service.ts).
    FormTemplateRepository.count({ ...sharedFindOpts, ownership: "all" }),
    requesterOidStr ? FormTemplateRepository.count({ ...sharedFindOpts, ownership: "mine" }) : Promise.resolve(0),
  ]);

  return {
    items: rawItems.map((t) => fmt<FormTemplate>(t)),
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.ceil(total / safeLimit),
    counts: { all: allCount, mine: mineCount },
  };
};

export const getFormTemplateByIdService = async (id: string): Promise<FormTemplate> => {
  const found = await FormTemplateRepository.findById(id);
  if (!found) throw new NotFoundError("Template não encontrado.");
  return fmt(found);
};

/**
 * Mesma coisa, mas aplicando a regra de visibilidade (RDN de Templates):
 * `shared`/`global` qualquer um vê, `personal` só o dono (ou admin). Usado
 * nos caminhos de leitura/uso pública — não em update/delete, onde admin
 * precisa conseguir enxergar (e moderar) um template pessoal de outro usuário.
 */
export const getVisibleFormTemplateService = async (
  id: string,
  requesterUid: string,
  isAdmin = false,
): Promise<FormTemplate> => {
  const template = await getFormTemplateByIdService(id);
  const requesterOidStr = await resolveActorId(requesterUid);
  assertTemplatePermission(template, requesterOidStr, isAdmin, "view");
  return template;
};

export const updateFormTemplateService = async (
  id: string,
  updates: {
    title?: string;
    description?: string;
    tags?: string[];
    isEditableByOthers?: boolean;
    theme?: FormTheme;
    /** Parcial por contrato do frontend — mescla sobre o settings ATUAL do template, igual updateFormService. */
    settings?: unknown;
  },
  actorUid: string,
  isAdmin: boolean,
): Promise<FormTemplate> => {
  const template = await getFormTemplateByIdService(id);
  const actorOidStr = await resolveActorId(actorUid);
  assertTemplatePermission(template, actorOidStr, isAdmin, "edit");

  const { settings: rawSettings, ...rest } = updates;
  const payload: typeof rest & { settings?: ReturnType<typeof normalizeFormSettings>; updatedBy?: Awaited<ReturnType<typeof resolveUserObjectId>> } = {
    ...rest,
  };

  if (Object.prototype.hasOwnProperty.call(updates, "settings")) {
    payload.settings = normalizeFormSettings(rawSettings, template.settings ?? DEFAULT_FORM_SETTINGS);
  }

  const updatedByOid = await resolveUserObjectId(actorUid);
  const updated = await FormTemplateRepository.updateById(id, { ...payload, updatedBy: updatedByOid });
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

/** personal→shared (dono ou admin) / qualquer→global (admin only) — RDN 4.2/4.4. */
export const setVisibilityService = async (
  id: string,
  targetVisibility: Extract<TemplateVisibility, "shared" | "global">,
  actorUid: string,
  isAdmin: boolean,
): Promise<FormTemplate> => {
  const template = await getFormTemplateByIdService(id);
  const actorOidStr = await resolveActorId(actorUid);

  if (targetVisibility === "global") {
    assertTemplatePermission(template, actorOidStr, isAdmin, "toGlobal");
  } else {
    assertTemplatePermission(template, actorOidStr, isAdmin, "toShared");
    if (template.visibility !== "personal") {
      throw new ConflictError("Template já não é mais personal.");
    }
  }

  const updatedByOid = await resolveUserObjectId(actorUid);
  const updated = await FormTemplateRepository.updateById(id, { visibility: targetVisibility, updatedBy: updatedByOid });
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

export const archiveFormTemplateService = async (
  id: string,
  actorUid: string,
  isAdmin: boolean,
): Promise<FormTemplate> => {
  const template = await getFormTemplateByIdService(id);
  const actorOidStr = await resolveActorId(actorUid);
  assertTemplatePermission(template, actorOidStr, isAdmin, "archive");

  const updated = await FormTemplateRepository.archiveById(id, actorOidStr ?? undefined);
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

export const unarchiveFormTemplateService = async (
  id: string,
  actorUid: string,
  isAdmin: boolean,
): Promise<FormTemplate> => {
  const template = await getFormTemplateByIdService(id);
  const actorOidStr = await resolveActorId(actorUid);
  assertTemplatePermission(template, actorOidStr, isAdmin, "archive");

  const updated = await FormTemplateRepository.unarchiveById(id);
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

export const incrementFormTemplateUsageService = async (id: string): Promise<FormTemplate> => {
  const updated = await FormTemplateRepository.incrementUsage(id);
  if (!updated) throw new NotFoundError("Template não encontrado.");
  return fmt(updated);
};

/** Top N por `lastUsedAt` — consumido pelo orquestrador de "Usados recentemente" (shared/recentTemplates.service.ts), que combina com TemplateDiscipline e corta em 25 no total. */
export const listRecentlyUsedFormTemplatesService = async ({
  requesterId,
  isAdmin = false,
  limit = 25,
}: {
  requesterId?: string | null;
  isAdmin?: boolean;
  limit?: number;
}): Promise<FormTemplate[]> => {
  const requesterOidStr = await resolveActorId(requesterId);
  const docs = await FormTemplateRepository.findRecentlyUsed({ requesterId: requesterOidStr, isAdmin, limit });
  return docs.map((d) => fmt<FormTemplate>(d));
};

export const deleteFormTemplateService = async (
  id: string,
  actorUid: string,
  isAdmin: boolean,
  hard = false,
): Promise<void> => {
  const template = await getFormTemplateByIdService(id);
  const actorOidStr = await resolveActorId(actorUid);
  assertTemplatePermission(template, actorOidStr, isAdmin, "delete");

  if (hard) {
    const deleted = await FormTemplateRepository.hardDeleteById(id);
    if (!deleted) throw new NotFoundError("Template não encontrado.");

    // Hard-delete não passa por updateFormTemplateService — sem isso, os
    // assets referenciados (imagens de `sections` + `formSnapshot`) ficariam
    // com reference_count preso pra sempre (mesmo tratamento de deleteFormService).
    const imageRefs = extractImageIdsFromDocument({
      sections: deleted.sections as IFormSection[] | undefined,
      formSnapshot: deleted.formSnapshot,
    });
    await Promise.all(imageRefs.map((ref) => decrementAssetReference(ref.imageId)));
    return;
  }

  const deletedByOid = await resolveUserObjectId(actorUid);
  const deleted = await FormTemplateRepository.softDeleteById(id, deletedByOid);
  if (!deleted) throw new NotFoundError("Template não encontrado.");
};

/**
 * Duplica um template — sempre nasce `personal` do ator que duplicou,
 * independente da visibilidade/dono do original (mesmo princípio de "toda
 * cópia é independente" do RDN). Requer só permissão de visualização.
 */
export const duplicateFormTemplateService = async (
  id: string,
  actorUid: string,
  isAdmin: boolean,
): Promise<FormTemplate> => {
  await getVisibleFormTemplateService(id, actorUid, isAdmin);
  const original = await FormTemplateRepository.findByIdLean(id);
  if (!original) throw new NotFoundError("Template não encontrado.");

  const actorOid = await resolveUserObjectId(actorUid);
  const duplicatedSections = await referenceSectionImages(original.sections as IFormSection[] | undefined);
  const referencedSnapshot = await referenceSingleImage(original.formSnapshot, "form-screenshot");

  const created = await FormTemplateRepository.create({
    title: `${original.title} (cópia)`,
    description: original.description ?? "",
    sections: duplicatedSections,
    theme: original.theme,
    settings: original.settings,
    templateType: "form",
    visibility: "personal",
    ownerId: actorOid,
    tags: original.tags ?? [],
    usageCount: 0,
    createdBy: actorOid,
    formSnapshot: referencedSnapshot,
  });
  return fmt(created);
};

export type BulkFormTemplateActionResult = {
  archived?: string[];
  deleted?: string[];
  failed: { id: string; reason: string }[];
};

/**
 * Loop sequencial (não transacional) — mesmo padrão de
 * bulkArchiveTemplatesService/bulkDeleteTemplatesService (discipline
 * templates): item com erro não aborta o lote, entra em `failed`.
 */
export const bulkArchiveFormTemplatesService = async (
  ids: string[],
  actorUid: string,
  isAdmin: boolean,
): Promise<BulkFormTemplateActionResult> => {
  const archived: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await archiveFormTemplateService(id, actorUid, isAdmin);
      archived.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao arquivar template") });
    }
  }

  return { archived, failed };
};

export const bulkDeleteFormTemplatesService = async (
  ids: string[],
  actorUid: string,
  isAdmin: boolean,
  hard = false,
): Promise<BulkFormTemplateActionResult> => {
  const deleted: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await deleteFormTemplateService(id, actorUid, isAdmin, hard);
      deleted.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao remover template") });
    }
  }

  return { deleted, failed };
};

/**
 * Usa o template por cópia — cria um Form novo no contexto informado
 * (determinado pelo router que chamou, nunca pelo body do client), com
 * `originFormId` apontando pro template só como rastreabilidade.
 */
export const useFormTemplateService = async (
  templateId: string,
  target: { type: "single" | "event"; eventId?: string | null; ownerId?: string | null },
  createdBy?: string | null,
  isAdmin = false,
): Promise<Form> => {
  if (createdBy) {
    // Garante visibilidade (shared/global ou personal do próprio requester) antes de copiar.
    await getVisibleFormTemplateService(templateId, createdBy, isAdmin);
  }
  const template = await FormTemplateRepository.findByIdLean(templateId);
  if (!template) throw new NotFoundError("Template não encontrado.");

  if (target.type === "event" && !target.eventId) {
    throw new BadRequestError("eventId obrigatório para formulários do tipo 'event'.");
  }

  const createdByOid = await resolveUserObjectId(createdBy);
  const ownerOid = target.type === "single" ? await resolveUserObjectId(target.ownerId) : null;

  // Referencia (não clona mais) as imagens de `sections` — o form criado a
  // partir do template aponta pros mesmos `imageId`s, com `reference_count`
  // incrementado; excluir de um lado só decrementa a contagem, nunca apaga
  // o Cloudinary enquanto outro form/template ainda referenciar.
  const duplicatedSections = await referenceSectionImages(template.sections as IFormSection[] | undefined);

  const created = await FormRepository.create({
    title: template.title,
    description: template.description ?? "",
    sections: duplicatedSections,
    theme: template.theme,
    settings: template.settings,
    type: target.type,
    eventId: target.type === "event" && target.eventId ? new Types.ObjectId(target.eventId) : null,
    ownerId: ownerOid,
    originFormId: template._id as Types.ObjectId,
    isPublished: false,
    status: "draft",
    createdBy: createdByOid,
  });

  await FormTemplateRepository.incrementUsage(templateId).catch(() => null);

  return fmtForm<Form>(created);
};

/**
 * Aplica um template dentro de um form `single` JÁ EXISTENTE — sobrescreve
 * title/description/sections/theme/settings a partir do template (usado
 * pelo seletor de templates de dentro do Form Builder, BuildFormTemplatesPage).
 *
 * Só `single`: forms `event` sincronizam `sections` via Yjs (realtime,
 * WebSocket + IndexedDB — ver form-sync.helpers.ts no frontend), nunca por
 * PATCH REST; sobrescrever `sections` aqui não propagaria pro documento Yjs
 * em sessão e seria desfeito/gerar conflito no próximo sync. Sem esse
 * caminho realtime no backend, aplicar template em form `event` existente
 * fica fora de escopo por ora — o frontend só habilita esta ação pra `single`.
 *
 * Só permitido em `draft` — evita sobrescrever estrutura de um form já
 * publicado (com respostas/avaliadores em andamento).
 */
export const applyFormTemplateToExistingFormService = async (
  formId: string,
  templateId: string,
  actorUid: string,
  isAdmin: boolean,
): Promise<Form> => {
  const form = await FormRepository.findByIdLean(formId);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  if (form.type !== "single") {
    throw new BadRequestError("Só é possível aplicar um template a um formulário individual.");
  }
  if (form.status !== "draft") {
    throw new BadRequestError("Só é possível aplicar um template a um formulário em rascunho.");
  }

  const template = await getVisibleFormTemplateService(templateId, actorUid, isAdmin);
  const templateDoc = await FormTemplateRepository.findByIdLean(templateId);
  if (!templateDoc) throw new NotFoundError("Template não encontrado.");

  const duplicatedSections = await referenceSectionImages(templateDoc.sections as IFormSection[] | undefined);

  const updatedByOid = await resolveUserObjectId(actorUid);
  const updated = await FormRepository.updateById(formId, {
    title: template.title,
    description: template.description ?? "",
    sections: duplicatedSections,
    theme: template.theme,
    settings: template.settings,
    updatedBy: updatedByOid,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");

  await FormTemplateRepository.incrementUsage(templateId).catch(() => null);

  return fmtForm<Form>(updated);
};

export const FormTemplateService = {
  createFormTemplateService,
  promoteFormToTemplateService,
  listFormTemplatesService,
  getFormTemplateByIdService,
  getVisibleFormTemplateService,
  updateFormTemplateService,
  setVisibilityService,
  archiveFormTemplateService,
  unarchiveFormTemplateService,
  incrementFormTemplateUsageService,
  listRecentlyUsedFormTemplatesService,
  deleteFormTemplateService,
  duplicateFormTemplateService,
  bulkArchiveFormTemplatesService,
  bulkDeleteFormTemplatesService,
  useFormTemplateService,
  applyFormTemplateToExistingFormService,
};
