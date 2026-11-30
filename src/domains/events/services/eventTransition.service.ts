// Transições de status do evento (iniciar, encerrar, cancelar, prorrogar, publicar resultado): re-exporta os casos de uso e monta o EventTransitionService.
import { completeEvent, startEvent } from "./eventStartComplete.service";
import { cancelEvent, extendEvent, recordTransitionFailure, reopenCancelledEvent } from "./eventCancelExtend.service";
import { publishEventResults, unpublishEventResults } from "./eventResultsPublication.service";
import { getEventLifecycleInfo, sendEndingSoonAlert, sendEventReminder } from "./eventLifecycleInfo.service";

export {
    EVENT_HAS_PENDING_EVALUATIONS_CODE,
    EVENT_NOT_COMPLETED_CODE,
    RESULTS_NOT_FROZEN_CODE,
    RESULTS_ALREADY_PUBLISHED_CODE,
    NO_RESULTS_TO_PUBLISH_CODE,
    MAX_EXTENSION_MS,
} from "./eventTransition.shared";
export type { TransitionReason, TransitionOptions, TransitionResult } from "./eventTransition.shared";
export {
    startEvent,
    completeEvent,
} from "./eventStartComplete.service";
export {
    cancelEvent,
    reopenCancelledEvent,
    extendEvent,
    recordTransitionFailure,
} from "./eventCancelExtend.service";
export {
    publishEventResults,
    unpublishEventResults,
} from "./eventResultsPublication.service";
export {
    getEventLifecycleInfo,
    sendEventReminder,
    sendEndingSoonAlert,
} from "./eventLifecycleInfo.service";
export type { EventLifecycleInfo } from "./eventLifecycleInfo.service";

export const EventTransitionService = {
  startEvent,
  completeEvent,
  cancelEvent,
  reopenCancelledEvent,
  extendEvent,
  publishEventResults,
  unpublishEventResults,
  recordTransitionFailure,
  sendEventReminder,
  sendEndingSoonAlert,
  getEventLifecycleInfo,
};
