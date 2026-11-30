// Porta do domínio de projetos: re-exporta os casos de uso e monta o ProjectService.
import { createProjectService, deleteManyProjectsService, deleteProjectService, importProjectsService, linkDisciplineService, updateProjectService } from "./projectCrud.service";
import { assertProjectBelongsToEvent, countCompletedEvaluationsForProject, getProjectByIdService, getProjectDetailService, listProjectsService } from "./projectQueries.service";
import { emergencyUnpublishProjectService, publishManyProjectsService, publishProjectService, unpublishProjectService } from "./projectPublish.service";
import { archiveManyProjectsService, archiveProjectService, unarchiveProjectService } from "./projectArchive.service";

export {
    createProjectService,
    importProjectsService,
    updateProjectService,
    deleteProjectService,
    deleteManyProjectsService,
    linkDisciplineService,
} from "./projectCrud.service";
export type { DeleteManyProjectsResult } from "./projectCrud.service";
export {
    getProjectByIdService,
    assertProjectBelongsToEvent,
    getProjectDetailService,
    listProjectsService,
    countCompletedEvaluationsForProject,
} from "./projectQueries.service";
export {
    publishProjectService,
    publishManyProjectsService,
    unpublishProjectService,
    emergencyUnpublishProjectService,
} from "./projectPublish.service";
export type { PublishManyProjectsResult } from "./projectPublish.service";
export {
    archiveProjectService,
    unarchiveProjectService,
    archiveManyProjectsService,
} from "./projectArchive.service";
export type { ArchiveManyProjectsResult } from "./projectArchive.service";

export const ProjectService = {
  createProjectService,
  importProjectsService,
  getProjectByIdService,
  assertProjectBelongsToEvent,
  getProjectDetailService,
  listProjectsService,
  updateProjectService,
  publishProjectService,
  publishManyProjectsService,
  countCompletedEvaluationsForProject,
  unpublishProjectService,
  emergencyUnpublishProjectService,
  archiveProjectService,
  archiveManyProjectsService,
  unarchiveProjectService,
  deleteProjectService,
  deleteManyProjectsService,
  linkDisciplineService,
};
