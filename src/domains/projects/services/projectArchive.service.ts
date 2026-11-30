import { ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { Project } from "@app-types/features/project/project.types";
import { ProjectRepository } from "../repositories/project.repository";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { fmt, notifyProjectChange } from "./project.shared";
import { assertProjectBelongsToEvent } from "./projectQueries.service";

export const archiveProjectService = async (
  id: string,
  archivedBy?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Project> => {
  // Arquivar tira o projeto de circulação; com avaliadores já escalados, o caminho é despublicar antes
  // (o que passa pela checagem de avaliações iniciadas / override de emergência).
  const current = await ProjectRepository.findById(id);
  if (current?.isPublished) {
    throw new ConflictError("Projeto publicado não pode ser arquivado — despublique-o primeiro.");
  }

  const archivedByOid = await resolveUserObjectId(archivedBy);
  const archived = await ProjectRepository.setArchived(id, true, archivedByOid);
  if (!archived) throw new NotFoundError("Projeto não encontrado.");
  const projectOut = fmt<Project>(archived);
  notifyProjectChange(projectOut, archivedBy, "project_archived", "project-archived", `Projeto ${bold(projectOut.name)} foi arquivado.`, opts);
  return projectOut;
};

export const unarchiveProjectService = async (
  id: string,
  archivedBy?: string | null,
  opts?: { skipActivity?: boolean },
): Promise<Project> => {
  const archivedByOid = await resolveUserObjectId(archivedBy);
  const unarchived = await ProjectRepository.setArchived(id, false, archivedByOid);
  if (!unarchived) throw new NotFoundError("Projeto não encontrado.");
  const projectOut = fmt<Project>(unarchived);
  notifyProjectChange(projectOut, archivedBy, "project_unarchived", "project-unarchived", `Projeto ${bold(projectOut.name)} foi desarquivado.`, opts);
  return projectOut;
};

export type ArchiveManyProjectsResult = {
  archived: string[];
  failed: { id: string; reason: string }[];
};

/** Bulk-archive — mesmo padrão de `deleteManyProjectsService`. */
export const archiveManyProjectsService = async (
  ids: string[],
  eventId: string,
  archivedBy?: string | null,
): Promise<ArchiveManyProjectsResult> => {
  const archived: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertProjectBelongsToEvent(id, eventId);
      await archiveProjectService(id, archivedBy, { skipActivity: true });
      archived.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao arquivar projeto") });
    }
  }

  if (archived.length > 0) {
    await recordBulkActivity(
      eventId,
      archivedBy,
      "project-archived",
      "project",
      buildBulkActivityMessage(archived.length, "projeto", "projetos", "arquivado", "arquivados"),
    );
  }

  return { archived, failed };
};
