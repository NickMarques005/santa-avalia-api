import { IFormSettings } from "@domains/forms/models/form.model.types";

/** Espelha DEFAULT_FORM_SETTINGS do frontend (form-settings.types.ts) — mesmo contrato, usado literalmente. */
export const DEFAULT_FORM_SETTINGS: IFormSettings = {
  visibility: "private",
  experience: {
    showQuestionNumbers: true,
    oneQuestionPerPage: false,
    showSectionProgress: true,
    autoSaveDraft: true,
    confirmBeforeSubmit: true,
    shuffleQuestions: false,
  },
  evaluation: {
    scoringMode: "none",
    maxScore: 10,
    setAverageScore: false,
    requireJustificationBelowAverage: false,
    showWeightsToEvaluator: true,
    allowGeneralComment: true,
    requireManualFinalGrade: false,
  },
};
