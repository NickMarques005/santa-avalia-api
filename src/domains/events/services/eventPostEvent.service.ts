import { AcademicEvent } from "@app-types/features/event/event.types";
import { ForbiddenError } from "@utils/errors";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import { getEventResultsService } from "@domains/evaluations/services/consolidation.service";
import { resolveGradeMode, resolveMaxScore } from "@domains/evaluations/utils/scoring/gradeMode.helper";
import { EventLiveRepository } from "../repositories/eventLive.repository";
import { PostEventOverview, PostEventProjectsPage, PostEventProjectsQuery } from "../dtos/eventPostEvent.dto";
import { canViewAllLiveEvaluations } from "../helpers/eventLive.helper";
import { checkEventPermission } from "../helpers/checkEventPermission.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { EXTERNAL_KEY_PREFIX } from "@domains/evaluations/utils/evaluatorIdentity.helper";
import {
  buildEvaluatorEngagement,
  buildPostEventParticipation,
  buildPostEventProjectRows,
  pagePostEventProjects,
  resolveResultVisibility,
  summarizePostEventResult,
} from "../helpers/eventPostEvent.helper";

const str = (value: unknown): string => String(value);

const loadParticipation = async (eventId: string, evaluatorId: string | null) => {
  if (!evaluatorId) return null;
  const evaluations = await EvaluationsRepository.findOwnEvaluationsWithGradeForEvent(eventId, evaluatorId);
  if (evaluations.length === 0) return null;

  const projectIds = new Set(evaluations.map((doc: any) => str(doc.projectId)));
  const [projectDocs, formDocs] = await Promise.all([
    EventLiveRepository.findProjectCards(eventId),
    EventLiveRepository.findFormScales(Array.from(new Set(evaluations.map((doc: any) => str(doc.formId))))),
  ]);
  const mine = projectDocs.filter((doc: any) => projectIds.has(str(doc._id)));
  const disciplineIds = Array.from(new Set(mine.map((doc: any) => doc.disciplineIds?.[0]).filter(Boolean).map(str)));
  const disciplines = new Map(
    (await EventLiveRepository.findDisciplineCards(disciplineIds)).map((doc: any) => [str(doc._id), doc.name as string]),
  );

  return buildPostEventParticipation(
    evaluations.map((doc: any) => ({
      evaluationId: str(doc._id),
      projectId: str(doc.projectId),
      formId: str(doc.formId),
      status: doc.status,
      grade: typeof doc.finalGrade === "number" ? doc.finalGrade : null,
    })),
    new Map(
      mine.map((doc: any) => [
        str(doc._id),
        {
          name: doc.name as string,
          disciplineName: disciplines.get(str(doc.disciplineIds?.[0])) ?? null,
          image: (doc.image?.url as string | undefined) ?? null,
        },
      ]),
    ),
    new Map(formDocs.map((doc: any) => [str(doc._id), resolveMaxScore(doc)])),
    new Set(formDocs.filter((doc: any) => resolveGradeMode(doc.settings) === "none").map((doc: any) => str(doc._id))),
  );
};

const loadEngagement = async (eventId: string) => {
  const rows = (await EvaluationsRepository.aggregateEvaluatorProgressForEvent(eventId)).map((row) => ({
    key: row.evaluatorId ? str(row.evaluatorId) : `${EXTERNAL_KEY_PREFIX}${str(row.inviteId)}`,
    memberId: row.evaluatorId ? str(row.evaluatorId) : null,
    externalName: row.externalName ?? null,
    total: row.total,
    completed: row.completed,
    lastSubmittedAt: row.lastSubmittedAt ?? null,
  }));
  const users = await userRepo.findUsersByIdsLean(rows.flatMap((row) => (row.memberId ? [row.memberId] : [])));
  return buildEvaluatorEngagement(rows, users);
};

/** `GET /events/:id/post-event` —resultado (conforme o papel), engajamento dos avaliadores e a participação do usuário. */
export const getEventPostEvent = async (event: AcademicEvent, uid: string): Promise<PostEventOverview> => {
  const eventId = event.id;
  const selfId = (event.members ?? []).find((member) => member.uid === uid)?.id ?? null;
  const canViewAll = canViewAllLiveEvaluations(event, uid);
  const canViewResults = checkEventPermission(event, uid, "canManageEvaluations");

  const [results, engagement, participation] = await Promise.all([
    getEventResultsService(eventId),
    canViewAll ? loadEngagement(eventId) : Promise.resolve(null),
    loadParticipation(eventId, selfId),
  ]);

  return {
    engagement,
    result: summarizePostEventResult(results, resolveResultVisibility(canViewResults, results.resultsPublishedAt)),
    participation,
  };
};

/** `GET /events/:id/post-event/projects` — cobertura por projeto (+ nota e sinalizações para quem vê o resultado). */
export const getEventPostEventProjects = async (
  event: AcademicEvent,
  uid: string,
  query: PostEventProjectsQuery,
): Promise<PostEventProjectsPage> => {
  if (!canViewAllLiveEvaluations(event, uid)) {
    throw new ForbiddenError("Sem permissão para ver o andamento de todos os projetos.", "INSUFFICIENT_EVENT_PERMISSION");
  }
  const canViewResults = checkEventPermission(event, uid, "canManageEvaluations");
  const [results, statusRows] = await Promise.all([
    getEventResultsService(event.id),
    EvaluationsRepository.aggregateStatusByProjectForEvent(event.id),
  ]);
  return pagePostEventProjects(buildPostEventProjectRows(results.items, statusRows, canViewResults), query, canViewResults);
};
