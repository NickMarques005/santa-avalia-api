import { IFormSection } from "@domains/forms/models/form.model.types";
import { Form } from "@app-types/features/form/form.types";
import { FormRepository } from "../repositories/form.repository";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, userSafeMessage } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { collectFormFlowIssues, FlowIssueSection } from "../helpers/formFlowIssues.helper";
import { collectQuestionConfigIssues, ConfigIssueQuestion } from "../helpers/questionConfigIssues.helper";
import { AutoScoringIssueSection, collectAutoScoringIssues, collectWeightDistributionIssues } from "../helpers/autoScoringIssues.helper";
import { resolveMaxScore } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import { assertFormNotClosed } from "../helpers/formStructureLock.helper";
import { flushActiveFormDoc, syncFormDocLock } from "@resources/yjs/formYjsDoc";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { releaseFormRevision } from "./formRevisionRelease.service";
import { assertFormNotLinkedToPublishedProject, assertNoOpenRevision, fmt, notifyFormChange } from "./form.shared";
import { assertCanEditForm, assertEventFormOwnership } from "./formAccess.service";

/**
 * O que um form precisa para ir ao ar — vale para publicar e para publicar uma REVISÃO (o rascunho passa pelas mesmas
 * regras: o avaliador nunca recebe uma estrutura que a publicação normal recusaria).
 */
export const assertFormPublishable = (form: { sections?: IFormSection[] | null; settings?: { evaluation?: { scoringMode?: string } | null } | null }): void => {
  if (!form.sections || form.sections.length === 0) {
    throw new BadRequestError("Formulário precisa de ao menos 1 seção para ser publicado.");
  }

  // Regras de resposta incoerentes (min > max, regex inválida...) não podem ir para o ar: o respondente ficaria
  // sem como responder ou com uma regra que nunca vale.
  const configIssues = collectQuestionConfigIssues(
    form.sections.flatMap((section) => section.content.filter((content) => content.type === "question")) as ConfigIssueQuestion[],
  );
  if (configIssues.length > 0) {
    throw new BadRequestError(`Corrija a configuração das perguntas antes de publicar: ${configIssues.join(" ")}`);
  }

  // Lógica condicional que aponta para pergunta/seção inexistente ou que volta no fluxo nunca decidiria nada de verdade.
  const flowIssues = collectFormFlowIssues(form.sections as unknown as FlowIssueSection[]);
  if (flowIssues.length > 0) {
    throw new BadRequestError(`Corrija a lógica condicional antes de publicar: ${flowIssues.join(" ")}`);
  }

  // Pergunta automática de escolha/grade sem nenhum ponto nas opções/células: toda resposta valeria 0.
  if (form.settings?.evaluation?.scoringMode === "enabled") {
    const scoringIssues = collectAutoScoringIssues(form.sections as unknown as AutoScoringIssueSection[]);
    if (scoringIssues.length > 0) {
      throw new BadRequestError(
        `Defina os pontos das opções/células antes de publicar. Perguntas com pontuação automática sem pontos: ${scoringIssues.join(", ")}.`,
      );
    }
    // Pesos que não fecham (ex.: pergunta movida sem redistribuir): a nota sairia distorcida entre seções/perguntas.
    const weightIssues = collectWeightDistributionIssues(
      form.sections as unknown as Parameters<typeof collectWeightDistributionIssues>[0],
      resolveMaxScore(form as Parameters<typeof resolveMaxScore>[0]),
    );
    if (weightIssues.length > 0) {
      throw new BadRequestError(`Ajuste a pontuação antes de publicar: ${weightIssues.join(" ")}`);
    }
  }
};

/** `draft → published`. Exige pelo menos 1 seção. */
export const publishFormService = async (
  id: string,
  actorId?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Form> => {
  // A árvore de forms type:"event" persiste via Yjs com debounce de 2s: grava o que ainda
  // está pendente ANTES de checar seções e de travar a estrutura, senão a última edição
  // seria descartada pela trava (e "ao menos 1 seção" olharia um estado velho).
  await flushActiveFormDoc(id);

  const form = await FormRepository.findById(id);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  if (form.status !== "draft") {
    throw new ConflictError("Só é possível publicar um formulário em draft.");
  }
  assertFormPublishable(form);

  const actorOid = await resolveUserObjectId(actorId);
  const updated = await FormRepository.updateById(id, {
    status: "published",
    isPublished: true,
    publishedBy: actorOid,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  syncFormDocLock(id, "published");
  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, actorId, "form_published", "form-published", `Formulário ${bold(formOut.title)} foi publicado.`, opts);
  return formOut;
};

/**
 * `published → draft`. Reabre edição estrutural e para de aceitar novas
 * respostas — respostas já recebidas são preservadas (não são apagadas nem
 * tocadas aqui). Forms `type: "event"` ficam bloqueados enquanto estiverem
 * vinculados (via FormAssignment) a um Project já publicado — o mesmo motivo
 * pelo qual publishProjectService exige todo form vinculado já publicado
 *; despublicar o projeto primeiro libera o
 * form. Forms `type: "single"` não têm essa restrição (não vinculados a
 * projeto).
 */
export const unpublishFormService = async (id: string, actorId?: string | null): Promise<Form> => {
  const form = await FormRepository.findById(id);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  assertFormNotClosed(form.status, "despublicado");
  if (form.status !== "published") {
    throw new ConflictError("Só é possível despublicar um formulário publicado.");
  }

  if (form.type === "event") await assertFormNotLinkedToPublishedProject(id, "despublicar");
  assertNoOpenRevision(form, "despublicar");

  const updated = await FormRepository.updateById(id, {
    status: "draft",
    isPublished: false,
    publishedBy: null,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  syncFormDocLock(id, "draft");
  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, actorId, "form_unpublished", "form-unpublished", `Formulário ${bold(formOut.title)} foi despublicado.`);
  return formOut;
};

/**
 * `draft | published → archived`. Tira o form das listagens ativas sem excluir: respostas preservadas, não aceita
 * novos preenchimentos. Desarquivar sempre volta para `draft` (ver restoreFormService).
 */
export const archiveFormService = async (
  id: string,
  actorId?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Form> => {
  const form = await FormRepository.findById(id);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  assertFormNotClosed(form.status, "arquivado");
  if (form.status !== "published" && form.status !== "draft") {
    throw new ConflictError("Este formulário já está arquivado.");
  }
  await assertFormNotLinkedToPublishedProject(id, "arquivar");
  assertNoOpenRevision(form, "arquivar");

  const updated = await FormRepository.updateById(id, {
    status: "archived",
    isPublished: false,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  syncFormDocLock(id, "archived");
  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, actorId, "form_archived", "form-archived", `Formulário ${bold(formOut.title)} foi arquivado.`, opts);
  return formOut;
};

export type ArchiveManyFormsResult = {
  archived: string[];
  failed: { id: string; reason: string }[];
};

/** Bulk-archive — mesmo padrão de `deleteManyFormsService` (1 endpoint, 1 activity resumida no fim). */
export const archiveManyFormsService = async (
  ids: string[],
  eventId: string,
  actorId?: string | null,
): Promise<ArchiveManyFormsResult> => {
  const archived: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertEventFormOwnership(id, eventId);
      await archiveFormService(id, actorId, { skipActivity: true });
      archived.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao arquivar formulário") });
    }
  }

  if (archived.length > 0) {
    await recordBulkActivity(
      eventId,
      actorId,
      "form-archived",
      "form",
      buildBulkActivityMessage(archived.length, "formulário", "formulários", "arquivado", "arquivados"),
    );
  }

  return { archived, failed };
};

export type PublishManyFormsResult = {
  published: string[];
  failed: { id: string; reason: string }[];
};

/**
 * Bulk-publish — mesmo padrão de `archiveManyFormsService`: cada id passa pelas MESMAS regras do
 * publish singular (draft + ao menos 1 seção) e falha isoladamente, sem abortar o lote; 1 única
 * EventActivity resume os publicados (cada form ainda emite seu socket individual).
 */
export const publishManyFormsService = async (
  ids: string[],
  eventId: string,
  actorId?: string | null,
): Promise<PublishManyFormsResult> => {
  const published: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertEventFormOwnership(id, eventId);
      await publishFormService(id, actorId, { skipActivity: true });
      published.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao publicar formulário") });
    }
  }

  if (published.length > 0) {
    await recordBulkActivity(
      eventId,
      actorId,
      "form-published",
      "form",
      buildBulkActivityMessage(published.length, "formulário", "formulários", "publicado", "publicados"),
    );
  }

  return { published, failed };
};

/**
 * Chamado no encerramento do evento, ANTES da transição pra `completed` — passa todos os forms `event`
 * publicados do evento para `closed`: foram usados nas avaliações e não mudam mais (nem editar, arquivar ou
 * excluir). Respostas preservadas. Forms em `draft` ficam de fora; é idempotente (só pega os `published`).
 * Só emite o socket de cada form — o encerramento do evento já registra a activity.
 */
export const closePublishedEventFormsService = async (eventId: string): Promise<string[]> => {
  const forms = await FormRepository.findAllForComputedSort({ eventId, type: "event", status: "published" });
  const closed: string[] = [];

  for (const form of forms) {
    const id = String((form as any)._id);
    // Revisão aberta no encerramento: o evento acabou, o rascunho nunca vai ao ar — descarta (libera pausa e imagens).
    if ((form as any).revisionState) await releaseFormRevision(id);
    const updated = await FormRepository.updateById(id, { status: "closed", isPublished: false });
    if (!updated) continue;
    syncFormDocLock(id, "closed");
    const formOut = fmt<Form>(updated);
    notifyFormChange(formOut, null, "form_updated", "form-updated", `Formulário ${bold(formOut.title)} foi encerrado.`, { skipActivity: true });
    closed.push(id);
  }

  return closed;
};

/** `archived → draft`. Nunca volta direto pra `published`. */
export const restoreFormService = async (
  id: string,
  actorId?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Form> => {
  const form = await FormRepository.findById(id);
  if (!form) throw new NotFoundError("Formulário não encontrado.");
  if (form.status !== "archived") {
    throw new ConflictError("Só é possível restaurar um formulário arquivado.");
  }

  const updated = await FormRepository.updateById(id, {
    status: "draft",
    isPublished: false,
  });
  if (!updated) throw new NotFoundError("Formulário não encontrado.");
  syncFormDocLock(id, "draft");
  const formOut = fmt<Form>(updated);
  notifyFormChange(formOut, actorId, "form_restored", "form-restored", `Formulário ${bold(formOut.title)} foi restaurado para rascunho.`, opts);
  return formOut;
};

export type RestoreManyFormsResult = {
  restored: string[];
  failed: { id: string; reason: string }[];
};

// Desarquivar em lote no evento — mesmo padrão de `archiveManyFormsService`: cada id passa pelas regras do
// restore singular e falha isolado; 1 activity resumida no fim.
export const restoreManyFormsService = async (
  ids: string[],
  eventId: string,
  actorId?: string | null,
): Promise<RestoreManyFormsResult> => {
  const restored: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertEventFormOwnership(id, eventId);
      await restoreFormService(id, actorId, { skipActivity: true });
      restored.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao desarquivar formulário") });
    }
  }

  if (restored.length > 0) {
    await recordBulkActivity(
      eventId,
      actorId,
      "form-restored",
      "form",
      buildBulkActivityMessage(restored.length, "formulário", "formulários", "desarquivado", "desarquivados"),
    );
  }

  return { restored, failed };
};

// Desarquivar em lote na biblioteca — só forms individuais que o usuário edita. Form de evento continua
// pela rota do evento (canManageResources + evento aberto), igual ao restore singular.
export const restoreManyMyFormsService = async (
  ids: string[],
  actorId: string,
): Promise<RestoreManyFormsResult> => {
  const restored: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      const form = await assertCanEditForm(id, actorId);
      if (form.type !== "single") throw new ForbiddenError("Restaure este formulário pela página do evento.");
      await restoreFormService(id, actorId);
      restored.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao desarquivar formulário") });
    }
  }

  return { restored, failed };
};
