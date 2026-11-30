import { IForm, IFormHeader, IFormSection, IFormSettings } from "@domains/forms/models/form.model.types";
import { Form } from "@app-types/features/form/form.types";
import { FormRepository } from "../repositories/form.repository";
import { FormBinRepository } from "../repositories/formBin.repository";
import { purgeForms } from "./formPurge.service";
import { FormAssignmentService } from "@domains/formAssignments/services/formAssignment.service";
import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { normalizeFormSettings } from "../helpers/normalizeFormSettings";
import { DEFAULT_FORM_SETTINGS } from "../helpers/defaultFormSettings";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkAndNotifyMainTaskProgress } from "@domains/events/services/eventMainTasks.service";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { Types } from "mongoose";
import { resolveImageField, resolveFormSnapshotField, syncSectionImages, referenceSectionImages, referenceSingleImage, referenceHeaderImages } from "../helpers/syncSectionImages.helper";
import { normalizeFormSections } from "../helpers/normalizeFormContent.helper";
import { assertFormNotClosed, assertFormStructureEditable, isFormStructureLocked, pickScoringSettings } from "../helpers/formStructureLock.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { recordFormEdit } from "@domains/admin/services/usageRecorder.service";
import { CreateOpts, assertFormHasNoStartedEvaluations, assertFormNotLinkedToPublishedProject, assertNoOpenRevision, fmt, notifyFormChange } from "./form.shared";
import { assertCanEditForm, assertEventFormOwnership } from "./formAccess.service";

/** Cria form novo — sempre vazio (`sections: []`), conteúdo é tarefa do Form Builder (fora de escopo). */
export const createFormService = async (opts: CreateOpts): Promise<Form> => {
  const { title, description = "", type, eventId = null, ownerId = null, createdBy = null, theme, scoring, header, settings } = opts;

  if (type === "event" && !eventId) {
    throw new BadRequestError("eventId obrigatório para formulários do tipo 'event'.");
  }
  if (type === "single" && !ownerId) {
    throw new BadRequestError("ownerId obrigatório para formulários do tipo 'single'.");
  }

  const createdByOid = await resolveUserObjectId(createdBy);
  const ownerOid = await resolveUserObjectId(ownerId);
  const normalizedSettings = normalizeFormSettings(settings);

  const payload: Partial<IForm> & { createdBy?: typeof createdByOid } = {
    title,
    description,
    sections: [],
    theme,
    scoring,
    header,
    settings: normalizedSettings,
    type,
    eventId: type === "event" && eventId ? new Types.ObjectId(eventId) : null,
    ownerId: type === "single" ? ownerOid : null,
    isPublished: false,
    status: "draft",
    createdBy: createdByOid,
  };

  const created = await FormRepository.create(payload);
  const formOut = fmt<Form>(created);
  notifyFormChange(formOut, createdBy, "form_created", "form-created", `Formulário ${bold(formOut.title)} foi criado.`);
  // forms (EventMainTask) pode ter virado true com essa criação — só se for form de evento.
  if (formOut.eventId) checkAndNotifyMainTaskProgress(formOut.eventId, createdBy);
  return formOut;
};

export const updateFormService = async (
  id: string,
  updates: Partial<Pick<IForm, "title" | "description" | "theme" | "header" | "scoring">> & {
    settings?: unknown;
    // Shape solto por design (mesmo padrão de `settings`) — a validação real
    // de estrutura é feita pelo schema Mongoose (`formSectionSchema`) no updateById.
    sections?: Record<string, unknown>[];
    formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
  },
  updatedBy?: string,
): Promise<Form> => {
  const { settings: rawSettings, formSnapshot: rawSnapshot, ...rest } = updates;

  // Form de evento encerrado não aceita nenhuma edição. Fora isso, a estrutura só é editável em draft
  // (ver formStructureLock.helper.ts); metadados (título, descrição, tema, header, miniatura) passam
  // livres nos demais status.
  const lockCheck = await FormRepository.findByIdLean(id);
  if (lockCheck) {
    assertFormNotClosed(lockCheck.status, "editado");
    // Revisão aberta: estrutura, pontuação e configurações vão para o rascunho (PATCH …/revision) — gravar aqui
    // seria sobrescrito (ou se perderia) na publicação da revisão.
    if (lockCheck.revisionState && (rest.sections !== undefined || rest.scoring !== undefined || rawSettings !== undefined)) {
      throw new ConflictError(
        "Há uma revisão aberta deste formulário: altere perguntas, pontuação e configurações pela revisão.",
        "FORM_REVISION_OPEN",
      );
    }
    if (rest.sections !== undefined || rest.scoring !== undefined) assertFormStructureEditable(lockCheck.status);
  }

  // Remove de cada item de content os campos que não se aplicam ao seu
  // type/questionType (ex: grid/fileConfig vazios fora de contexto) — ver
  // normalizeFormContent.helper.ts.
  if (rest.sections) {
    rest.sections = normalizeFormSections(rest.sections);
  }
  recordFormEdit(id);
  const updatedByOid = await resolveUserObjectId(updatedBy);
  const payload: Partial<IForm> & { updatedBy?: typeof updatedByOid } = {
    ...rest,
    sections: rest.sections as IFormSection[] | undefined,
    updatedBy: updatedByOid,
  };

  // `settings` na edição é parcial e mescla sobre o settings ATUAL do form
  // (não sobre DEFAULT_FORM_SETTINGS) — só normaliza/re-consulta quando o
  // client de fato mandou o campo.
  if (Object.prototype.hasOwnProperty.call(updates, "settings")) {
    const current = await FormRepository.findById(id);
    if (!current) throw new NotFoundError("Formulário não encontrado.");
    payload.settings = normalizeFormSettings(
      rawSettings,
      (current.settings as IFormSettings) ?? DEFAULT_FORM_SETTINGS,
    );

    // Só as opções que mudam COMO a nota é calculada/agregada travam junto com a
    // estrutura; experiência, visibilidade e notificações seguem editáveis.
    if (
      isFormStructureLocked(current.status) &&
      pickScoringSettings(payload.settings) !== pickScoringSettings(current.settings as IFormSettings)
    ) {
      assertFormStructureEditable(current.status);
    }
  }

  // Ajusta a contagem de referência sempre que `formSnapshot` muda — mesmo
  // `resolveImageField` usado pra header/sections, não só o caso "novo vem de
  // temp/". Necessário pro restore de versão (`restoreFormVersionService`)
  // reapontar `Form.formSnapshot` pro asset (já permanente) da versão
  // restaurada: sem o compare incondicional old x new, o asset antigo (não
  // mais usado) ficava com `reference_count` preso pra sempre, e o asset
  // restaurado nunca ganhava a referência de volta.
  if (Object.prototype.hasOwnProperty.call(updates, "formSnapshot")) {
    const current = await FormRepository.findById(id);
    payload.formSnapshot = await resolveFormSnapshotField(
      current?.formSnapshot
        ? {
            url: current.formSnapshot.url,
            imageId: current.formSnapshot.imageId ?? null,
            contentHash: current.formSnapshot.contentHash ?? null,
            sourceHash: current.formSnapshot.sourceHash ?? null,
          }
        : null,
      rawSnapshot ?? null,
    );
  }

  // header é mandado inteiro em todo autosave (título/descrição inclusos) —
  // só mexe em Cloudinary quando bannerImageId/imageReferenceImageId de fato
  // mudam (resolveHeaderImageField compara antigo x novo internamente).
  if (rest.header) {
    const current = await FormRepository.findById(id);
    const oldHeader = current?.header;

    const [banner, imageReference] = await Promise.all([
      resolveImageField(
        oldHeader?.bannerUrl,
        oldHeader?.bannerImageId,
        rest.header.bannerUrl,
        rest.header.bannerImageId,
        "form-banner",
        "banner do form",
      ),
      resolveImageField(
        oldHeader?.imageReferenceUrl,
        oldHeader?.imageReferenceImageId,
        rest.header.imageReferenceUrl,
        rest.header.imageReferenceImageId,
        "form-reference",
        "imagem de referência do form",
      ),
    ]);

    payload.header = {
      ...rest.header,
      bannerUrl: banner.url,
      bannerImageId: banner.imageId,
      imageReferenceUrl: imageReference.url,
      imageReferenceImageId: imageReference.imageId,
    };
  }

  // sections só chega aqui pra forms type:"single" (type:"event" persiste a
  // árvore via Yjs — ver formYjsPersistence.ts, caminho de escrita separado
  // que não passa por updateFormService). Percorre a árvore movendo/limpando
  // imagens de seção/pergunta/opção — mesmo princípio de resolveImageField,
  // casado por id em vez de campo único.
  if (rest.sections) {
    const current = await FormRepository.findById(id);
    payload.sections = (await syncSectionImages(
      rest.sections,
      current?.sections as IFormSection[] | undefined,
    )) as unknown as IFormSection[];
  }

  const updated = await FormRepository.updateById(id, payload);
  if (!updated) throw new NotFoundError("Formulário não encontrado.");

  // Acumula quem editou via PATCH REST — mesmo mecanismo usado pelo servidor
  // Yjs (forms type:"event"), aqui cobrindo autosave de forms type:"single"
  //.
  if (updatedByOid) {
    await FormRepository.addEditors(id, [updatedByOid]);
  }

  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, updatedBy, "form_updated", "form-updated", `Formulário ${bold(formOut.title)} foi atualizado.`);
  return formOut;
};

/**
 * Mover para a lixeira (soft delete com prazo de purga). A exclusão definitiva só existe pela lixeira
 * (`formBin.service` → `purgeForms`), que libera assets e versões.
 */
export const deleteFormService = async (
  id: string,
  deletedBy?: string,
  opts?: { skipActivity?: boolean },
): Promise<Form | null> => {
  const current = await FormRepository.findByIdLean(id);
  if (current) assertFormNotClosed(current.status, "excluído");
  if (current) assertNoOpenRevision(current, "excluir");
  await assertFormNotLinkedToPublishedProject(id, "excluir");
  await assertFormHasNoStartedEvaluations(id);

  const deletedByOid = await resolveUserObjectId(deletedBy);
  const deleted = await FormRepository.softDeleteById(id, deletedByOid);
  if (!deleted) throw new NotFoundError("Formulário não encontrado.");

  // Mesmo em soft delete, os vínculos precisam ser rompidos de verdade — se
  // o form for restaurado depois, os vínculos têm que ser refeitos do zero.
  await FormAssignmentService.cascadeUnlinkFormAssignmentsByForm(id);

  const formOut = fmt<Form>(deleted);
  notifyFormChange(formOut, deletedBy, "form_deleted", "form-deleted", `Formulário ${bold(formOut.title)} foi movido para a lixeira.`, opts);
  return formOut;
};

/**
 * Remoção interna imediata, sem passar pela lixeira — só para forms que o próprio sistema criou e precisa descartar
 * (rascunho de importação que falhou, cópia de apresentação que deixou de ser usada). Mesmas travas do delete comum;
 * libera assets e versões via `purgeForms`. Nunca exposta como rota.
 */
export const hardDeleteFormService = async (
  id: string,
  deletedBy?: string,
  opts?: { skipActivity?: boolean },
): Promise<void> => {
  const current = await FormRepository.findByIdLean(id);
  if (!current) return;
  assertFormNotClosed(current.status, "excluído");
  assertNoOpenRevision(current, "excluir");
  await assertFormNotLinkedToPublishedProject(id, "excluir");
  await assertFormHasNoStartedEvaluations(id);

  const purgeable = await FormBinRepository.findForPurgeById(id);
  if (!purgeable) return;

  // Rompe FormAssignments/ProjectSessionAssignments deste form — sem isso ficariam apontando para um form que não existe mais
  await FormAssignmentService.cascadeUnlinkFormAssignmentsByForm(id);
  await purgeForms([purgeable]);

  const formOut = fmt<Form>(current);
  notifyFormChange(formOut, deletedBy, "form_deleted", "form-deleted", `Formulário ${bold(formOut.title)} foi removido.`, opts);
};

/**
 * Bulk-delete — mesmo padrão de `deleteManyDisciplinesService`: loop
 * sequencial não-transacional (item com erro não aborta o lote), 1 endpoint
 * só (sem o frontend chamar o delete singular em loop). Cada id passa por
 * `assertEventFormOwnership`. Activity: cada item emite seu socket
 * individual, mas SKIPA a EventActivity individual — no fim do lote, 1 única
 * linha resume tudo.
 */
export type DeleteManyFormsResult = {
  deleted: string[];
  failed: { id: string; reason: string }[];
};

export const deleteManyFormsService = async (
  ids: string[],
  eventId: string,
  deletedBy?: string,
): Promise<DeleteManyFormsResult> => {
  const deleted: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertEventFormOwnership(id, eventId);
      await deleteFormService(id, deletedBy, { skipActivity: true });
      deleted.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao remover formulário") });
    }
  }

  if (deleted.length > 0) {
    await recordBulkActivity(
      eventId,
      deletedBy,
      "form-deleted",
      "form",
      buildBulkActivityMessage(deleted.length, "formulário", "formulários", "removido", "removidos"),
    );
  }

  return { deleted, failed };
};

/**
 * Duplica um form — sempre cópia independente, nunca vínculo vivo.
 * `targetType`/`targetEventId`/`targetOwnerId` definem o contexto de destino
 * (determinado pelo router que chamou, nunca pelo body do client).
 * `single` forms podem ser copiados em qualquer status exceto `archived`.
 * `presentation`: cópia sem dono nem evento, sempre privada — pertence ao projeto da
 * apresentação que a referencia em `formIds` (nunca aparece na biblioteca).
 */
export const duplicateFormService = async (
  id: string,
  target: { type: "single" | "event" | "presentation"; eventId?: string | null; ownerId?: string | null },
  title: string | undefined,
  createdBy?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Form> => {
  const source = await FormRepository.findByIdLean(id);
  if (!source) throw new NotFoundError("Formulário não encontrado.");
  if (source.status === "archived") {
    throw new ConflictError("Formulário arquivado não pode ser usado como origem de cópia.");
  }

  const createdByOid = await resolveUserObjectId(createdBy);
  const ownerOid = target.type === "single" ? await resolveUserObjectId(target.ownerId) : null;

  // Referencia (não clona mais) cada asset do Cloudinary usado pelo form de
  // origem — a cópia aponta pros mesmos `imageId`s, com `reference_count`
  // incrementado (ver AssetService). Excluir a imagem (ou o form) de um
  // lado só decrementa a contagem, nunca apaga o Cloudinary enquanto o
  // outro lado (original ou cópia) ainda referenciar.
  const [duplicatedSections, header, duplicatedSnapshot] = await Promise.all([
    referenceSectionImages(source.sections as IFormSection[] | undefined),
    source.header ? referenceHeaderImages<IFormHeader>(source.header) : undefined,
    referenceSingleImage(source.formSnapshot, "form-screenshot"),
  ]);

  const created = await FormRepository.create({
    title: title ?? `${source.title} (cópia)`,
    description: source.description ?? "",
    sections: duplicatedSections,
    theme: source.theme,
    settings: target.type === "presentation" ? ({ ...source.settings, visibility: "private" } as typeof source.settings) : source.settings,
    scoring: source.scoring,
    header,
    // `referenceSingleImage` só retorna url/imageId — reanexa o `contentHash`
    // do original (mesmo asset, mesmo conteúdo) pra manter o dedupe de
    // screenshot funcionando na cópia (`resolveFormSnapshotField`).
    formSnapshot: duplicatedSnapshot
      ? { ...duplicatedSnapshot, contentHash: source.formSnapshot?.contentHash ?? null }
      : null,
    type: target.type,
    eventId: target.type === "event" && target.eventId ? new Types.ObjectId(target.eventId) : null,
    ownerId: ownerOid,
    originFormId: source._id,
    isPublished: false,
    status: "draft",
    createdBy: createdByOid,
  });

  const formOut = fmt<Form>(created);
  notifyFormChange(formOut, createdBy, "form_created", "form-duplicated", `Formulário ${bold(formOut.title)} foi criado por duplicação.`, opts);
  // forms (EventMainTask) pode ter virado true com essa duplicação — só se for form de evento.
  if (formOut.eventId) checkAndNotifyMainTaskProgress(formOut.eventId, createdBy);
  return formOut;
};

export type AttachToEventResult = {
  eventId: string;
  status: "created" | "forbidden" | "not_found";
  form?: Form;
};

/**
 * Vincula um form individual (`single`) do próprio requester a N eventos —
 * cria, para cada evento, uma cópia independente `type:"event"` (mesmo
 * mecanismo de `duplicateFormService`, nunca vínculo vivo). Tolerante a
 * falha parcial: um evento sem permissão/inexistente não derruba os demais,
 * o chamador recebe o resultado por evento.
 */
export const attachFormToEventsService = async (
  formId: string,
  eventIds: string[],
  requesterUid: string,
): Promise<AttachToEventResult[]> => {
  await assertCanEditForm(formId, requesterUid);

  return Promise.all(
    eventIds.map(async (eventId): Promise<AttachToEventResult> => {
      const event = await getEventWithMembers(eventId);
      if (!event) return { eventId, status: "not_found" };
      if (!checkEventPermission(event, requesterUid, "canManageResources")) {
        return { eventId, status: "forbidden" };
      }
      const form = await duplicateFormService(formId, { type: "event", eventId }, undefined, requesterUid);
      return { eventId, status: "created", form };
    }),
  );
};
