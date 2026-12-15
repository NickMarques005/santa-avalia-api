import { NotFoundError } from "@utils/errors";
import { FormRepository } from "@domains/forms/repositories/form.repository";
import { ProjectResultRepository } from "@domains/evaluations/repositories/projectResult.repository";
import { findOnEventCompleteSchedules } from "@domains/reports/repositories/reportSchedule.repository";
import * as eventLifecycleRepo from "../repositories/eventLifecycle.repository";
import { describeLifecycleActions, getScheduledEndAt } from "../helpers/eventLifecyclePlan.helper";
import { EventLifecycleNotifications, PendingEvaluationsSummary } from "./eventLifecycleNotifications.service";

/**
 * Pré-visualização do encerramento: o que acontece se o organizador encerrar AGORA. Lido só quando o
 * diálogo "Encerrar evento" abre — por isso é um endpoint próprio e não parte de `GET /lifecycle`, que é recarregado a
 * cada socket de progresso e não deve pagar estas contagens. Só informa: quem decide é o organizador; o servidor não
 * bloqueia o encerramento por nada daqui (a única confirmação exigida segue sendo `acknowledgePending`).
 */
export interface EventClosePreview {
  /** Dá para encerrar agora (só estado do evento; a permissão é checada na rota). */
  canComplete: boolean;
  /** O fim agendado ainda está no futuro — encerrar agora é "antes do previsto" (todos os membros são avisados). */
  early: boolean;
  scheduledEndAt: string | null;
  /** Avaliações abertas — viram `not_evaluated` ao encerrar (mesmo resumo do 409 `EVENT_HAS_PENDING_EVALUATIONS`). */
  pendingEvaluations: PendingEvaluationsSummary;
  projects: {
    /** Projetos publicados do evento. */
    total: number;
    /** Sem nenhuma avaliação válida (concluída, com nota, não descartada) — ficam sem nota (premiação só manual). */
    withoutGrade: number;
  };
  /** Algum projeto terá nota. `false` ⇒ o evento fecha sem notas (a premiação ainda pode ser manual). */
  gradesExpected: boolean;
  /** Formulários publicados do evento que serão encerrados (congelados) junto com o evento. */
  formsToClose: number;
  /** Relatórios `on_event_complete` cadastrados — disparam logo após o resultado ser congelado. */
  onCompleteReports: number;
}

export const getEventClosePreview = async (eventId: string, now: Date = new Date()): Promise<EventClosePreview> => {
  const snapshot = await eventLifecycleRepo.findLifecycleSnapshotById(eventId);
  if (!snapshot || snapshot.isDeleted) throw new NotFoundError("Evento não encontrado.");

  const [pendingEvaluations, projects, gradedProjectIds, formsToClose, schedules] = await Promise.all([
    EventLifecycleNotifications.summarizePendingEvaluations(eventId),
    ProjectResultRepository.findRankableProjects(eventId),
    ProjectResultRepository.findProjectIdsWithGradedEvaluations(eventId),
    FormRepository.count({ eventId, type: "event", status: "published" }),
    findOnEventCompleteSchedules(eventId),
  ]);

  const graded = new Set(gradedProjectIds);
  const scheduledEnd = getScheduledEndAt(snapshot);

  return {
    canComplete: describeLifecycleActions(snapshot).canComplete,
    early: !!scheduledEnd && scheduledEnd.getTime() > now.getTime(),
    scheduledEndAt: scheduledEnd?.toISOString() ?? null,
    pendingEvaluations,
    projects: { total: projects.length, withoutGrade: projects.filter((project) => !graded.has(project.id)).length },
    gradesExpected: projects.some((project) => graded.has(project.id)),
    formsToClose,
    onCompleteReports: schedules.length,
  };
};
