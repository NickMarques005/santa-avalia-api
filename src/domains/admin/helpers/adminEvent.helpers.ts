import { Types } from "mongoose";
import { findUsersByIdsLean } from "@domains/users/repositories/user.repository";
import { ProjectModel } from "@domains/projects/models/project.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import {
  AdminEventItemResponseDto,
  EvaluationProgressDto,
} from "../dtos/response/adminEventManagement.dto";
import { BinEventItemResponseDto } from "../dtos/response/adminEventBin.dto";

/** "YYYY-MM-DD" -> "DD/MM/YYYY" */
function formatDateBR(dateStr: string): string {
  const [y, m, d] = dateStr.split("-");
  return `${d}/${m}/${y}`;
}

/** Rótulo curto do período do evento para a listagem administrativa. */
export function buildPeriodLabel(
  period: { startDate?: string | null; endDate?: string | null } | null | undefined,
): string | null {
  if (!period?.startDate) return null;
  const start = formatDateBR(period.startDate);
  if (!period.endDate || period.endDate === period.startDate) return start;
  return `${start} a ${formatDateBR(period.endDate)}`;
}

/** Mesmo critério de `mapToMyEventItem` (eventItemMapper.helper.ts). */
export function computeAlertType(doc: any): "upcoming_soon" | null {
  if (doc.status === "upcoming" && doc.period?.startDate) {
    const diffDays =
      (new Date(`${doc.period.startDate}T00:00:00`).getTime() - Date.now()) /
      86_400_000;
    if (diffDays >= 0 && diffDays <= 7) return "upcoming_soon";
  }
  return null;
}

/**
 * Progresso de avaliação por evento (`completed` = projetos com pelo menos
 * 1 Evaluation `status: "completed"`, `total` = total de projetos). Desde a
 * Tarefa 4 (Fase A), `Evaluation` já nasce em bulk pra todo projeto assim que
 * o evento vira `in_progress` — presença de Evaluation deixou de significar
 * "avaliado", por isso o filtro por status.
 */
async function buildEvaluationProgressMap(
  eventIds: string[],
): Promise<Map<string, EvaluationProgressDto>> {
  const map = new Map<string, EvaluationProgressDto>();
  if (eventIds.length === 0) return map;

  const eventObjectIds = eventIds.map((id) => new Types.ObjectId(id));

  const projectGroups = await ProjectModel.aggregate([
    { $match: { eventId: { $in: eventObjectIds }, isDeleted: { $ne: true } } },
    { $group: { _id: "$eventId", total: { $sum: 1 }, projectIds: { $push: "$_id" } } },
  ]);

  if (projectGroups.length === 0) return map;

  const allProjectIds = projectGroups.flatMap((g) => g.projectIds as Types.ObjectId[]);
  const evaluatedProjectIds = new Set(
    (
      await EvaluationModel.aggregate([
        { $match: { projectId: { $in: allProjectIds }, status: "completed" } },
        { $group: { _id: "$projectId" } },
      ])
    ).map((r) => String(r._id)),
  );

  for (const group of projectGroups) {
    const completed = (group.projectIds as Types.ObjectId[]).filter((pid) =>
      evaluatedProjectIds.has(String(pid)),
    ).length;
    map.set(String(group._id), { completed, total: group.total });
  }

  return map;
}

/** Mapeia documentos AcademicEvent (lean) para o DTO da listagem admin, com enriquecimento em lote (organizador + progresso de avaliação). */
export async function mapToAdminEventItems(
  docs: any[],
): Promise<AdminEventItemResponseDto[]> {
  if (docs.length === 0) return [];

  const organizerIds = Array.from(
    new Set(
      docs
        .map((d) => d.organizerIds?.[0])
        .filter(Boolean)
        .map((id: any) => String(id)),
    ),
  );
  const eventIds = docs.map((d) => String(d._id));

  const [organizerMap, progressMap] = await Promise.all([
    findUsersByIdsLean(organizerIds),
    buildEvaluationProgressMap(eventIds),
  ]);

  return docs.map((doc) => {
    const organizerId = doc.organizerIds?.[0] ? String(doc.organizerIds[0]) : undefined;
    const organizer = organizerId ? organizerMap.get(organizerId) : undefined;

    return {
      id: String(doc._id),
      slug: doc.slug,
      name: doc.name,
      status: doc.status,
      periodLabel: buildPeriodLabel(doc.period),
      startDate: doc.period?.startDate ?? null,
      imageUrl: doc.image?.url ?? null,
      projectCount: progressMap.get(String(doc._id))?.total ?? 0,
      memberCount: (doc.memberIds ?? []).length,
      evaluationProgress: progressMap.get(String(doc._id)),
      alertType: computeAlertType(doc),
      isPublished: doc.isPublished ?? false,
      isArchived: doc.isArchived ?? false,
      archivedAt: doc.archivedAt ? new Date(doc.archivedAt).toISOString() : null,
      organizerName: organizer?.name,
      organizerEmail: organizer?.email,
      createdAt: new Date(doc.createdAt).toISOString(),
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
    };
  });
}

/** Idem `mapToAdminEventItems`, com `deletedAt`/`deletedBy` da lixeira. */
export async function mapToBinEventItems(
  docs: any[],
): Promise<BinEventItemResponseDto[]> {
  const base = await mapToAdminEventItems(docs);
  const docsById = new Map(docs.map((d) => [String(d._id), d]));

  return base.map((item) => {
    const doc = docsById.get(item.id);
    return {
      ...item,
      deletedAt: doc?.deletedAt ? new Date(doc.deletedAt).toISOString() : new Date().toISOString(),
      deletedBy: doc?.deletedBy ? String(doc.deletedBy) : null,
    };
  });
}
