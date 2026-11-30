// Porta do domínio de disciplinas: re-exporta os casos de uso e monta o DisciplineService.
import { createDisciplineService, createManyDisciplinesService, resolveDisciplinesByNameService } from "./disciplineCreate.service";
import { applyDisciplineTemplateService, saveDisciplineAsTemplateService } from "./disciplineTemplates.service";
import { assertDisciplineBelongsToEvent, getDisciplineByIdService, getDisciplineDetailService, listDisciplinesService } from "./disciplineQueries.service";
import { deleteDisciplineService, deleteManyDisciplinesService, unlinkDisciplineFromProjectsService, updateDisciplineService } from "./disciplineEdit.service";

export {
    applyDisciplineTemplateService,
    saveDisciplineAsTemplateService,
} from "./disciplineTemplates.service";
export {
    createDisciplineService,
    createManyDisciplinesService,
    resolveDisciplinesByNameService,
} from "./disciplineCreate.service";
export type { CreateManyDisciplinesResult, ResolveDisciplinesByNameResult } from "./disciplineCreate.service";
export {
    updateDisciplineService,
    deleteDisciplineService,
    deleteManyDisciplinesService,
    unlinkDisciplineFromProjectsService,
} from "./disciplineEdit.service";
export type { DeleteManyDisciplinesResult, UnlinkDisciplineProjectsResult } from "./disciplineEdit.service";
export {
    listDisciplinesService,
    getDisciplineByIdService,
    assertDisciplineBelongsToEvent,
    getDisciplineDetailService,
} from "./disciplineQueries.service";

export const DisciplineService = {
  createDisciplineService,
  createManyDisciplinesService,
  resolveDisciplinesByNameService,
  applyDisciplineTemplateService,
  saveDisciplineAsTemplateService,
  listDisciplinesService,
  getDisciplineByIdService,
  assertDisciplineBelongsToEvent,
  getDisciplineDetailService,
  updateDisciplineService,
  deleteDisciplineService,
  deleteManyDisciplinesService,
  unlinkDisciplineFromProjectsService,
};
