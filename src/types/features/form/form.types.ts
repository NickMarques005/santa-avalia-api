import { WithAudit } from "@app-types/audit/audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";
import type { IFormCondition, ISectionFlow, IVisibilityRule } from "@app-types/models/form.model.types";

export type FormStatus = "draft" | "published" | "archived" | "closed";

/** Reservado: só "single"/"event" têm endpoints nesta tarefa (ver form.model.types.ts). */
export type FormType = "single" | "event" | "presentation";

export type FormThemeColor =
  | "blue"
  | "purple"
  | "wine"
  | "red"
  | "orange"
  | "white"
  | "green"
  | "teal"
  | "indigo"
  | "yellow";

export interface FormTheme {
  color?: FormThemeColor;
}

export type ScoringMode = "none" | "enabled";
export type SubmissionMode = "single" | "singleWithRevision" | "multiple";
export type AggregationMethod = "mean" | "median" | "trimmedMean" | "weightedMean";
export type NotificationChannel = "inApp" | "email" | "both";

/** `private` (padrão) só o dono; `unlisted` qualquer autenticado com o link; `public` também aparece em listagens ("Todos"). */
export type FormVisibility = "public" | "private" | "unlisted";

export interface FormSettings {
  visibility: FormVisibility;
  experience: {
    showQuestionNumbers: boolean;
    oneQuestionPerPage: boolean;
    showSectionProgress: boolean;
    autoSaveDraft: boolean;
    confirmBeforeSubmit: boolean;
    shuffleQuestions: boolean;
  };
  evaluation: {
    scoringMode: ScoringMode;
    maxScore: number;
    setAverageScore: boolean;
    averageScore?: number;
    requireJustificationBelowAverage: boolean;
    showWeightsToEvaluator: boolean;
    /** Campo opcional de comentário geral no passo de conclusão da avaliação. Ausente = true. */
    allowGeneralComment?: boolean;
    /** Opt-in: com `scoringMode: "none"`, o avaliador informa uma nota ao finalizar. Ausente = false. */
    requireManualFinalGrade?: boolean;
  };
  submission: {
    mode: SubmissionMode;
    allowSubmissionAfterEvent: boolean;
    confirmationMessage?: string;
  };
  reports: {
    includeComments: boolean;
    aggregationMethod: AggregationMethod;
    showScoreBreakdownByCriteria: boolean;
    generateComparativeCharts: boolean;
  };
  notifications: {
    notifyOnSubmission: boolean;
    notifyOnBelowAverage: boolean;
    channel: NotificationChannel;
  };
}

export type FormQuestionType =
  | "short_text"
  | "long_text"
  | "multiple_choice"
  | "checkboxes"
  | "dropdown"
  | "linear_scale"
  | "rating"
  | "file_upload"
  | "date"
  | "time"
  | "multiple_choice_grid"
  | "checkbox_grid"
  | "signature"
  | "email"
  | "number";

export type FormGenericFeature = "description";
export type FormQuestionFeature =
  | FormGenericFeature
  | "validation"
  | "randomizeOptions"
  | "limitOneResponsePerColumn"
  | "conditionalLogic"
  | "includeTime"
  | "includeYear";
export type FormTitleDescriptionFeature = FormGenericFeature;
export type FormImageFeature = FormGenericFeature | "caption";

export interface ChoiceOptionItem {
  id: string;
  label: string;
  imageUrl?: string;
  weight?: {
    enabled: boolean;
    points: number;
    isCorrect?: boolean;
  };
}

export interface InlineImageData {
  url: string;
  alignment: "start" | "center" | "end";
  width?: number;
  height?: number;
  caption?: string;
  dimensions?: {
    width: number;
    height: number;
    aspectRatio: number;
  };
  alt?: string;
}

export interface QuestionWeight {
  enabled: boolean;
  percentage: number;
  maxPoints: number;
  scoringType: "auto" | "manual" | "none";
}

export interface RubricLevel {
  id: string;
  label: string;
  description: string;
  points: number;
  order: number;
}

export interface QuestionRubric {
  enabled: boolean;
  levels: RubricLevel[];
  requireJustification: boolean;
}

export interface GridWeightConfig {
  enabled: boolean;
  weights: Record<string, number>;
}

export type VisibilityCondition = IFormCondition;

export interface FormContentBase {
  id: string;
  order: number;
}

export interface FormTitleDescription extends FormContentBase {
  type: "title-description";
  title: string;
  description?: string;
  activeFeatures: FormTitleDescriptionFeature[];
}

export interface FormImage extends FormContentBase {
  type: "image";
  title?: string;
  description?: string;
  image?: InlineImageData;
  caption?: string;
  activeFeatures: FormImageFeature[];
}

export interface FormVideo extends FormContentBase {
  type: "video";
  title?: string;
  description?: string;
  video?: {
    videoId: string;
    mimeType: string;
    size: number;
    durationSec: number;
    codecWarning?: boolean;
    audioWarning?: boolean;
    alignment?: "start" | "center" | "end";
    width?: number;
    caption?: string;
  };
  activeFeatures: FormImageFeature[];
}

export interface QuestionStructure {
  questionType: FormQuestionType;
  question: string;
  description?: string;
  isRequired?: boolean;
  hasInlineImage?: boolean;
  inlineImage?: InlineImageData;
  placeholder?: string;
  options?: ChoiceOptionItem[];
  optionsConfig?: {
    allowOther?: boolean;
    otherLabel?: string;
    otherWeight?: { enabled: boolean; points: number; isCorrect?: boolean };
  };
  validation?: Record<string, unknown>;
  scale?: Record<string, unknown>;
  fileConfig?: {
    maxFiles: number;
    allowedTypes: string[];
    maxSizeMB: number;
  };
  grid?: {
    rows: string[];
    cols: string[];
  };
  gridWeights?: GridWeightConfig;
  min?: number;
  max?: number;
  step?: number;
  conditional?: {
    visibleIf?: IVisibilityRule;
  };
  weight?: QuestionWeight;
  rubric?: QuestionRubric;
  meta?: Record<string, unknown>;
}

export type FormQuestion = FormContentBase &
  QuestionStructure & {
    type: "question";
    activeFeatures: FormQuestionFeature[];
  };

export type FormContent = FormQuestion | FormTitleDescription | FormImage | FormVideo;

export interface SectionWeight {
  enabled: boolean;
  percentage: number;
  maxPoints: number;
}

export type SectionEndAction = "continue" | "submit";

export interface FormSection {
  id: string;
  title?: string;
  description?: string;
  order: number;
  content: FormContent[];
  weight?: SectionWeight;
  settings?: {
    shuffleQuestions?: boolean;
    showProgress?: boolean;
  };
  endAction?: SectionEndAction;
  flow?: ISectionFlow;
}

export interface FormBase {
  id: string;
  title: string;
  description?: string;
  sections: FormSection[];
  theme?: FormTheme;
  settings?: FormSettings;
  type: FormType;
  eventId?: string;
  ownerId?: string;
  originFormId?: string;
  isPublished: boolean;
  publishedBy?: string | null;
  status: FormStatus;
  createdBy?: string | null;
  updatedBy?: string | null;
  /**
   * Snapshot renderizado do form (imagem, Cloudinary — contexto
   * `form-screenshot`, geração 100% automática/sistema). Mesmo padrão de
   * `image` em Project/Discipline (url + imageId), ainda sem lógica de
   * geração/upload (tarefa futura) — só o campo já preparado.
   */
  formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
  /** Computado na leitura a partir de `formSnapshot.url` (ver withFormSnapshotUrl) — nunca persistido. */
  formSnapshotUrl?: string | null;
  /** Link de visualização — só `type:"single"`. */
  viewToken?: string | null;
  /** Computado na leitura a partir de `sections.length` (ver fmt em form.services.ts) — nunca persistido. */
  sectionsCount?: number;
  /** Computado na leitura via `countFormFields(sections)` (ver fmt em form.services.ts) — nunca persistido. */
  fieldCount?: number;
  /**
   * Computado a partir de FormAssignment (contrato form↔projeto, Form não
   * guarda esse vínculo diretamente) via `enrichWithProjects` em
   * form.services.ts — nunca persistido. Só populado pra forms type
   * "event"; "single" sempre `[]`.
   */
  projects?: FormLinkedProjectSummary[];
  /**
   * Avaliações concluídas (não descartadas, internas ou externas) deste form, somando as cópias de apresentação
   * — via `enrichWithResponsesCount` em form.services.ts, nunca persistido. Só nas leituras de gestão
   * (listagem/detalhe); ausente na leitura do Form Builder.
   */
  responsesCount?: number;
}

/**
 * Resumo do projeto vinculado a um form. `isPublished` alimenta a trava do
 * front: form ligado a projeto publicado não pode ser excluído/arquivado/despublicado.
 */
export interface FormLinkedProjectSummary {
  id: string;
  name: string;
  avatarUrl: string | null;
  isPublished: boolean;
}

export type Form = WithAudit<WithLifecycle<FormBase>>;
