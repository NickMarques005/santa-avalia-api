// Porta do domínio de formulários: re-exporta os casos de uso (cada um no seu arquivo) e monta o FormService.
import { attachFormToEventsService, createFormService, deleteFormService, deleteManyFormsService, duplicateFormService, hardDeleteFormService, updateFormService } from "./formCrud.service";
import { getFormDetailService, listFormItemsForImportService, listFormsService, listImportableEventFoldersService, listImportableFormsService, listMyFormsService, listRecentFormsService } from "./formQueries.service";
import { assertCanEditForm, assertEventFormOwnership, assertFormEventOpen, assertFormViewAccess, assertValidDuplicateSource, getFormByIdService } from "./formAccess.service";
import { archiveFormService, archiveManyFormsService, publishFormService, publishManyFormsService, restoreFormService, restoreManyFormsService, restoreManyMyFormsService, unpublishFormService } from "./formStatus.service";
import { getFormBuilderStatsService, getFormsEditingNowService, getFormsOverviewService, getFormsPresenceService } from "./formInsights.service";
import { getFormByViewTokenService, getOrCreateViewLinkService, regenerateViewLinkService, revokeViewLinkService } from "./formViewLink.service";

export {
    fmt,
    notifyFormChange,
} from "./form.shared";
export {
    createFormService,
    updateFormService,
    deleteFormService,
    hardDeleteFormService,
    deleteManyFormsService,
    duplicateFormService,
    attachFormToEventsService,
} from "./formCrud.service";
export type { DeleteManyFormsResult, AttachToEventResult } from "./formCrud.service";
export {
    listFormsService,
    listMyFormsService,
    listRecentFormsService,
    listImportableFormsService,
    listImportableEventFoldersService,
    listFormItemsForImportService,
    getFormDetailService,
} from "./formQueries.service";
export {
    getFormByIdService,
    assertCanEditForm,
    assertFormEventOpen,
    assertFormViewAccess,
    assertEventFormOwnership,
    assertValidDuplicateSource,
} from "./formAccess.service";
export {
    assertFormPublishable,
    publishFormService,
    unpublishFormService,
    archiveFormService,
    archiveManyFormsService,
    publishManyFormsService,
    closePublishedEventFormsService,
    restoreFormService,
    restoreManyFormsService,
    restoreManyMyFormsService,
} from "./formStatus.service";
export type { ArchiveManyFormsResult, PublishManyFormsResult, RestoreManyFormsResult } from "./formStatus.service";
export {
    getOrCreateViewLinkService,
    regenerateViewLinkService,
    revokeViewLinkService,
    getFormByViewTokenService,
} from "./formViewLink.service";
export {
    filterPresenceVisibleFormIds,
    getFormsPresenceService,
    getFormsEditingNowService,
    getFormBuilderStatsService,
    getFormsOverviewService,
} from "./formInsights.service";

export const FormService = {
  createFormService,
  listFormsService,
  listMyFormsService,
  listRecentFormsService,
  listImportableFormsService,
  listImportableEventFoldersService,
  listFormItemsForImportService,
  getFormByIdService,
  assertCanEditForm,
  assertFormEventOpen,
  assertFormViewAccess,
  assertEventFormOwnership,
  getFormDetailService,
  assertValidDuplicateSource,
  updateFormService,
  deleteFormService,
  hardDeleteFormService,
  deleteManyFormsService,
  duplicateFormService,
  publishFormService,
  publishManyFormsService,
  unpublishFormService,
  archiveFormService,
  archiveManyFormsService,
  restoreFormService,
  restoreManyFormsService,
  restoreManyMyFormsService,
  attachFormToEventsService,
  getFormBuilderStatsService,
  getFormsPresenceService,
  getFormsEditingNowService,
  getFormsOverviewService,
  getOrCreateViewLinkService,
  regenerateViewLinkService,
  revokeViewLinkService,
  getFormByViewTokenService,
};
