import { BadRequestError, ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { Project } from "@app-types/features/project/project.types";
import { ProjectRepository } from "../repositories/project.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { EVALUATION_PENDING_STATUSES } from "@domains/evaluations/models/evaluation.model.types";
import { createEvaluationsForProject } from "@domains/evaluations/services/evaluation.service";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import * as formRepo from "@domains/forms/repositories/form.repository";
import * as eventRepo from "@domains/events/repositories/eventCore.repository";
import { assertProjectBelongsToEvent, countCompletedEvaluationsForProject, getProjectByIdService } from "./projectQueries.service";
import { fmt, notifyProjectChange } from "./project.shared";


/**
 * Publica o projeto (`isPublished: false → true`) — trava vínculos de formulário e
 * avaliadores (FormAssignment), além de excluir/arquivar o projeto e excluir/arquivar/
 * despublicar os formulários vinculados. Nome, descrição, imagem, membros, data de entrega
 * e disciplinas seguem editáveis (não mudam o que/quem/como é avaliado). Exige, nesta ordem:
 * 1. Ao menos 1 FormAssignment vinculado ao projeto.
 * 2. Cada FormAssignment referencia um Form com status "published".
 * 3. Soma de relativeWeight dos FormAssignments = 100, SE algum estiver definido.
 */
/**
 * Projeto publicado com o evento já `in_progress` (criado/republicado depois do `event-start`) → gera na hora as
 * avaliações dele; `createEvaluationsForProject` ignora evento que não está em andamento (o `event-start` cobre
 * os demais casos). Best-effort: o projeto já está publicado e a criação é idempotente — falhar aqui só loga.
 */
const materializeEvaluationsOnPublish = async (eventId: string, projectId: string): Promise<void> => {
  try {
    await createEvaluationsForProject(eventId, projectId);
  } catch (err) {
    console.error("(publishProjectService) Falha ao criar Evaluations do projeto publicado:", err);
  }
};

/**
 * Projeto despublicado sai da avaliação: apaga as avaliações ainda sem trabalho (`scheduled`/`available`) pra não
 * sobrarem pro avaliador. Iniciadas/concluídas ficam (só existem no override de emergência) e `not_evaluated`/
 * `no_show` ficam como histórico. Republicar recria as pendentes. Best-effort, como `materializeEvaluationsOnPublish`.
 */
const discardPendingEvaluationsOnUnpublish = async (projectId: string): Promise<void> => {
  try {
    await EvaluationsRepository.deleteByProjectAndStatuses(projectId, EVALUATION_PENDING_STATUSES);
  } catch (err) {
    console.error("(unpublishProjectService) Falha ao descartar Evaluations pendentes do projeto:", err);
  }
};

/**
 * Republicar devolve ao avaliador as `in_progress` bloqueadas pela retirada. Se um form do projeto estiver com a revisão
 * pausando as respostas, as avaliações dele voltam para a pausa da revisão (inclusive as recém-criadas).
 */
const releaseWithdrawalLocksOnPublish = async (projectId: string, formIds: string[]): Promise<void> => {
  try {
    await EvaluationsRepository.unlockProjectWithdrawalLocks(projectId);
    const paused = await formRepo.findFormsWithPausedResponses(formIds);
    for (const form of paused) {
      await EvaluationsRepository.lockOpenEvaluationsForFormRevision(String(form._id), form.revisionState?.startedById ?? null);
    }
  } catch (err) {
    console.error("(publishProjectService) Falha ao liberar as avaliações do projeto retirado:", err);
  }
};

/**
 * Evento em andamento com sessões designadas (`sessionMode: "assigned"`): o projeto só entra se cada vínculo restrito ao
 * período da sessão já estiver numa sessão — a mesma exigência da prontidão (`sessions_unassigned`) que vale ao
 * publicar o evento. Sem isso as avaliações nasceriam sem janela de sessão. Antes do início a prontidão cobre.
 */
const assertSessionsAssignedForLivePublish = async (
  eventId: string,
  assignments: { _id: unknown; restrictedToSessionPeriod?: boolean }[],
): Promise<void> => {
  const event = await eventRepo.findEventByIdSelect(eventId, "status settings.evaluation.sessionMode");
  if (event?.status !== "in_progress" || (event.settings?.evaluation?.sessionMode ?? "free") !== "assigned") return;
  const sessionBound = assignments.filter((a) => a.restrictedToSessionPeriod !== false);
  if (sessionBound.length === 0) return;
  const psa = await ProjectSessionAssignmentRepository.findByFormAssignmentIds(sessionBound.map((a) => String(a._id)));
  const assigned = new Set(psa.map((s) => String(s.formAssignmentId)));
  if (sessionBound.some((a) => !assigned.has(String(a._id)))) {
    throw new BadRequestError(
      "O evento usa sessões designadas — coloque cada vínculo deste projeto restrito ao período da sessão em uma sessão antes de publicá-lo.",
      "SESSIONS_UNASSIGNED",
    );
  }
};

export const publishProjectService = async (
  id: string,
  actorId?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Project> => {
  const project = await getProjectByIdService(id);
  if (project.isPublished) throw new ConflictError("Projeto já está publicado.");

  const assignments = await FormAssignmentRepository.findByProject(id);
  if (assignments.length === 0) {
    throw new BadRequestError("Projeto precisa de ao menos um formulário vinculado (FormAssignment) para ser publicado.");
  }

  const forms = await formRepo.findFormsByIdsSelect(assignments.map((a) => a.formId), "_id status");
  const statusByFormId = new Map(forms.map((f) => [String(f._id), f.status]));
  const unpublished = assignments.find((a) => statusByFormId.get(String(a.formId)) !== "published");
  if (unpublished) {
    throw new BadRequestError("Todos os formulários vinculados precisam estar publicados.");
  }

  const withWeight = assignments.filter((a) => a.relativeWeight != null);
  if (withWeight.length > 0) {
    const sum = withWeight.reduce((acc, a) => acc + (a.relativeWeight ?? 0), 0);
    if (Math.abs(sum - 100) > 0.001) {
      throw new BadRequestError(`A soma dos pesos relativos definidos precisa ser 100 (atual: ${sum}).`);
    }
  }

  await assertSessionsAssignedForLivePublish(String(project.eventId), assignments);

  const updated = await ProjectRepository.updateById(id, { isPublished: true, publishedAt: new Date() });
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  await materializeEvaluationsOnPublish(String(updated.eventId), id);
  await releaseWithdrawalLocksOnPublish(id, assignments.map((a) => String(a.formId)));
  const projectOut = fmt<Project>(updated);
  notifyProjectChange(projectOut, actorId, "project_published", "project-published", `Projeto ${bold(projectOut.name)} foi publicado.`, opts);
  return projectOut;
};

export type PublishManyProjectsResult = {
  published: string[];
  failed: { id: string; reason: string }[];
};

/**
 * Bulk-publish — mesmo padrão de `archiveManyProjectsService`: cada id passa pelas MESMAS regras do
 * publish singular (vínculo, forms publicados, pesos) e falha isoladamente, sem abortar o lote; 1
 * única EventActivity resume os publicados (cada um ainda emite seu socket individual).
 */
export const publishManyProjectsService = async (
  ids: string[],
  eventId: string,
  actorId?: string | null,
): Promise<PublishManyProjectsResult> => {
  const published: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertProjectBelongsToEvent(id, eventId);
      await publishProjectService(id, actorId, { skipActivity: true });
      published.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao publicar projeto") });
    }
  }

  if (published.length > 0) {
    await recordBulkActivity(
      eventId,
      actorId,
      "project-published",
      "project",
      buildBulkActivityMessage(published.length, "projeto", "projetos", "publicado", "publicados"),
    );
  }

  return { published, failed };
};

/** Despublica livremente, a menos que já haja Evaluation em andamento/concluída — nesse caso, exige override de emergência. */
export const unpublishProjectService = async (id: string, actorId?: string | null): Promise<Project> => {
  const project = await getProjectByIdService(id);
  if (!project.isPublished) throw new ConflictError("Projeto não está publicado.");

  const startedCount = await countCompletedEvaluationsForProject(id);
  if (startedCount > 0) {
    throw new ConflictError(
      "Este projeto tem avaliações em andamento ou concluídas — use o override de emergência (organizador/admin).",
    );
  }

  const updated = await ProjectRepository.updateById(id, { isPublished: false, publishedAt: null });
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  await discardPendingEvaluationsOnUnpublish(id);
  const projectOut = fmt<Project>(updated);
  notifyProjectChange(projectOut, actorId, "project_unpublished", "project-unpublished", `Projeto ${bold(projectOut.name)} foi despublicado.`);
  return projectOut;
};

/**
 * Despublica ignorando a checagem de Evaluation completed — ação de risco
 * elevado, só organizer/admin (garantido pelo middleware de rota, não
 * `canManageResources`). Sempre grava EventActivity com kind próprio para
 * ficar destacado no histórico. É a "retirada" do projeto no evento em andamento:
 * as `completed` seguem contando (ver `isRankableProject`), as `in_progress` ficam
 * bloqueadas até republicar e as pendentes são descartadas.
 */
export const emergencyUnpublishProjectService = async (id: string, actorId?: string | null): Promise<Project> => {
  const project = await getProjectByIdService(id);
  if (!project.isPublished) throw new ConflictError("Projeto não está publicado.");

  const updated = await ProjectRepository.updateById(id, { isPublished: false, publishedAt: null });
  if (!updated) throw new NotFoundError("Projeto não encontrado.");
  await discardPendingEvaluationsOnUnpublish(id);
  await EvaluationsRepository.lockStartedEvaluationsForProjectWithdrawal(id, await resolveUserObjectId(actorId ?? null));
  const projectOut = fmt<Project>(updated);
  notifyProjectChange(
    projectOut,
    actorId,
    "project_unpublished",
    "project-emergency-unpublished",
    `Projeto ${bold(projectOut.name)} foi despublicado via override de emergência.`,
  );
  return projectOut;
};
