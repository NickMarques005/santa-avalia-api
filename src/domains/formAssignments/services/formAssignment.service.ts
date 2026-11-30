// Porta do domínio de vínculos form×projeto: re-exporta os casos de uso e monta o FormAssignmentService.
import { bulkCreateFormAssignmentsService, createFormAssignmentService } from "./formAssignmentCreate.service";
import { getFormAssignmentByIdService, getFormAssignmentDetailService, listFormAssignmentsByFormService, listFormAssignmentsByProjectService, listFormAssignmentsForEventService } from "./formAssignmentQueries.service";
import { bulkUpdateAccessModeService, updateFormAssignmentService } from "./formAssignmentUpdate.service";
import { bulkDeleteFormAssignmentsService, cascadeUnlinkFormAssignmentsByForm, cascadeUnlinkFormAssignmentsByProject, deleteFormAssignmentService } from "./formAssignmentDelete.service";

export {
    createFormAssignmentService,
    bulkCreateFormAssignmentsService,
} from "./formAssignmentCreate.service";
export type { BulkCreateFormAssignmentItem, BulkCreateFormAssignmentsResult } from "./formAssignmentCreate.service";
export {
    listFormAssignmentsForEventService,
    getFormAssignmentDetailService,
    listFormAssignmentsByProjectService,
    listFormAssignmentsByFormService,
    getFormAssignmentByIdService,
} from "./formAssignmentQueries.service";
export type { ListFormAssignmentsForEventOpts } from "./formAssignmentQueries.service";
export {
    updateFormAssignmentService,
    bulkUpdateAccessModeService,
} from "./formAssignmentUpdate.service";
export type { BulkUpdateAccessModeResult } from "./formAssignmentUpdate.service";
export {
    deleteFormAssignmentService,
    bulkDeleteFormAssignmentsService,
    cascadeUnlinkFormAssignmentsByProject,
    cascadeUnlinkFormAssignmentsByForm,
} from "./formAssignmentDelete.service";
export type { BulkDeleteFormAssignmentsResult } from "./formAssignmentDelete.service";

export const FormAssignmentService = {
  createFormAssignmentService,
  bulkCreateFormAssignmentsService,
  listFormAssignmentsForEventService,
  listFormAssignmentsByProjectService,
  listFormAssignmentsByFormService,
  getFormAssignmentByIdService,
  getFormAssignmentDetailService,
  updateFormAssignmentService,
  deleteFormAssignmentService,
  bulkDeleteFormAssignmentsService,
  bulkUpdateAccessModeService,
  cascadeUnlinkFormAssignmentsByProject,
  cascadeUnlinkFormAssignmentsByForm,
};
