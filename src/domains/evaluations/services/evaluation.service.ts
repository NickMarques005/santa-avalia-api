// Porta do domínio de avaliações: re-exporta os casos de uso (cada um no seu arquivo) e monta o EvaluationService.
import { loadAvailabilityContext, type AvailabilityContext } from "./availabilityContext.service";
import { bulkCreateEvaluationsForEvent, createEvaluationsForProject, syncEvaluationsAfterAssignmentEdit } from "./evaluationProvisioning.service";
import { getEvaluationByIdService, getEvaluationsOverviewSummaryService, listEventEvaluationsForManagementService, listMyEvaluationsService } from "./evaluationQueries.service";
import { submitEvaluationService, updateEvaluationAnswersService } from "./evaluationAnswers.service";
import { markNoShowService } from "./evaluationNoShow.service";
import { discardEvaluationService, lockEvaluationService, restoreDiscardedEvaluationService, setPublicFeedbackHiddenService, unlockEvaluationService } from "./evaluationManage.service";

export {
    fmt,
    emitEvaluationUpdate,
    notifyEvaluationChange,
} from "./evaluation.shared";
export {
    computeInitialStatus,
    buildEvaluationPayloadsForAssignment,
    bulkCreateEvaluationsForEvent,
    finalizeEventEvaluations,
    createEvaluationsForProject,
    syncEvaluationsAfterAssignmentEdit,
} from "./evaluationProvisioning.service";
export {
    assertCanViewEvaluation,
    listMyEvaluationsService,
    listEventEvaluationsForManagementService,
    getEvaluationsOverviewSummaryService,
    getEvaluationByIdService,
} from "./evaluationQueries.service";
export type { ListMyEvaluationsOpts, ListEventEvaluationsForManagementOpts } from "./evaluationQueries.service";
export {
    assertEditable,
    assertEvaluationEditable,
    withoutFileUploadQuestions,
    updateEvaluationAnswersService,
    saveEvaluationAnswers,
    submitEvaluationService,
    submitEvaluationAnswers,
} from "./evaluationAnswers.service";
export type { EvaluationDoc, EvaluationActor } from "./evaluationAnswers.service";
export {
    markNoShowService,
    markProjectNoShowService,
    undoNoShowService,
} from "./evaluationNoShow.service";
export {
    lockEvaluationService,
    unlockEvaluationService,
    discardEvaluationService,
    restoreDiscardedEvaluationService,
    setPublicFeedbackHiddenService,
} from "./evaluationManage.service";

export { loadAvailabilityContext, type AvailabilityContext };

export const EvaluationService = {
    bulkCreateEvaluationsForEvent,
    createEvaluationsForProject,
    syncEvaluationsAfterAssignmentEdit,
    listMyEvaluationsService,
    listEventEvaluationsForManagementService,
    getEvaluationsOverviewSummaryService,
    getEvaluationByIdService,
    updateEvaluationAnswersService,
    submitEvaluationService,
    markNoShowService,
    lockEvaluationService,
    unlockEvaluationService,
    discardEvaluationService,
    restoreDiscardedEvaluationService,
    setPublicFeedbackHiddenService,
};
