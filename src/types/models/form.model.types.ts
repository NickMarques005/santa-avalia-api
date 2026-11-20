import { Types } from "mongoose";
import { AuditableDocument } from "./audit.types";
import { WithLifecycle } from "@app-types/lifecycle/lifecycle.types";

export type FormStatus = "draft" | "published" | "archived" | "closed";

/**
 * Contexto de criação/uso do form — fixo após a criação, nunca muda.
 * `presentation` reservado na tipagem (domínio `presentations/` já existe no
 * backend) mas sem endpoints nesta tarefa — só `single`/`event`.
 */
export type FormType = "single" | "event" | "presentation";

/** Cor de tema do Form Builder — mesma união usada no frontend (form-theme.types.ts). */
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

export interface IFormTheme {
    color?: FormThemeColor;
}

/**
 * Espelha `FormScoringConfig` do frontend (form-scoring.types.ts) — objeto
 * completo, sem merge parcial no PATCH. `scale`/`autoDistribute`/
 * `showPointsPreview` são obrigatórios no frontend, mas opcionais aqui (mesmo
 * padrão relaxado dos demais DTOs do projeto — tolerância a payload parcial).
 */
export interface IFormScoringConfig {
    enabled?: boolean;
    maxScore?: number;
    scale?: { min: number; max: number };
    autoDistribute?: boolean;
    showPointsPreview?: boolean;
}

/**
 * Espelha `FormHeader` do frontend (form.types.ts) — `title`/`description` são
 * campos independentes de `Form.title`/`Form.description` (confirmado lendo
 * `form-data.slice.ts`/`persistence.actions.ts` do frontend: possuem actions e
 * debounce próprios). `title` opcional aqui (diferente do frontend, onde é
 * obrigatório) para tolerar objetos parciais, mesmo padrão relaxado dos
 * demais DTOs do projeto.
 */
export interface IFormHeader {
    title?: string;
    description?: string;
    bannerUrl?: string;
    bannerImageId?: string | null;
    imageReferenceUrl?: string;
    imageReferenceImageId?: string | null;
}

export type ScoringMode = "none" | "enabled";
export type SubmissionMode = "single" | "singleWithRevision" | "multiple";
export type AggregationMethod = "mean" | "median" | "trimmedMean" | "weightedMean";
export type NotificationChannel = "inApp" | "email" | "both";

/** `private` (padrão) só o dono; `unlisted` qualquer autenticado com o link; `public` também aparece em listagens ("Todos"). */
export type FormVisibility = "public" | "private" | "unlisted";

/** Espelha `FormSettings` do frontend (form-settings.types.ts) — mesmo contrato. */
export interface IFormSettings {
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
        /**
         * Opt-in do organizador: com `scoringMode: "none"`, o avaliador informa uma nota (0..maxScore) ao finalizar.
         * Ignorado com `scoringMode: "enabled"` (a nota é calculada). Ausente = false. Ver `resolveGradeMode`.
         */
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

export interface IChoiceOptionItem {
    id: string;
    label: string;
    imageUrl?: string;
    imageId?: string | null;
    weight?: {
        enabled: boolean;
        points: number;
        isCorrect?: boolean;
    };
}

export interface IInlineImageData {
    url: string;
    imageId?: string | null;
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

export interface IQuestionWeight {
    enabled: boolean;
    percentage: number;
    maxPoints: number;
    scoringType: "auto" | "manual" | "none";
}

export interface IRubricLevel {
    id: string;
    label: string;
    description: string;
    points: number;
    order: number;
}

export interface IQuestionRubric {
    enabled: boolean;
    levels: IRubricLevel[];
    requireJustification: boolean;
}

export interface IGridWeightConfig {
    enabled: boolean;
    weights: Record<string, number>;
}

export type ConditionOperator =
    | "equals"
    | "not_equals"
    | "contains"
    | "not_contains"
    | "gt"
    | "gte"
    | "lt"
    | "lte"
    | "is_answered"
    | "is_empty";

/** Questões de escolha comparam pelo id da opção (nunca pelo rótulo). `is_answered`/`is_empty` não usam `value`. */
export interface IFormCondition {
    questionId: string;
    operator: ConditionOperator;
    value?: string | number | boolean;
}

export interface IConditionGroup {
    match: "all" | "any";
    conditions: IFormCondition[];
}

/** Legado: um array puro de condições equivale a `{ match: "all" }`. */
export type IVisibilityRule = IConditionGroup | IFormCondition[];

export interface IFormContentBase {
    id: string;
    order: number;
}

export interface IFormTitleDescription extends IFormContentBase {
    type: "title-description";
    title: string;
    description?: string;
    activeFeatures: FormTitleDescriptionFeature[];
}

export interface IFormImage extends IFormContentBase {
    type: "image";
    title?: string;
    description?: string;
    image?: IInlineImageData;
    caption?: string;
    activeFeatures: FormImageFeature[];
}

/**
 * Vídeo do bloco `video`: `videoId` = key do objeto no R2 (`santaavalia/temp/videos/…` até o form ser salvo,
 * `santaavalia/forms/videos/…` depois). Sem URL — a reprodução usa URL assinada pedida na hora.
 */
export interface IVideoData {
    videoId: string;
    mimeType: string;
    size: number;
    durationSec: number;
    /** HEVC (.mov de iPhone) pode não tocar em todos os navegadores. */
    codecWarning?: boolean;
    /** O áudio pode não tocar em todos os navegadores. */
    audioWarning?: boolean;
    alignment?: "start" | "center" | "end";
    width?: number;
    caption?: string;
}

export interface IFormVideo extends IFormContentBase {
    type: "video";
    title?: string;
    description?: string;
    video?: IVideoData;
    activeFeatures: FormImageFeature[];
}

/** Espelha `QuestionStructure` do frontend (form-question-config.types.ts). */
export interface IQuestionStructure {
    questionType: FormQuestionType;
    question: string;
    description?: string;
    isRequired?: boolean;
    hasInlineImage?: boolean;
    inlineImage?: IInlineImageData;
    placeholder?: string;
    options?: IChoiceOptionItem[];
    optionsConfig?: {
        allowOther?: boolean;
        otherLabel?: string;
        otherWeight?: { enabled: boolean; points: number; isCorrect?: boolean };
    };
    // União varia por tipo de questão (texto/data/hora/email/número/checkbox/grid) — sem tipagem forte aqui.
    validation?: Record<string, unknown>;
    // LinearScaleConfig | RatingScaleConfig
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
    gridWeights?: IGridWeightConfig;
    min?: number;
    max?: number;
    step?: number;
    conditional?: {
        visibleIf?: IVisibilityRule;
    };
    weight?: IQuestionWeight;
    rubric?: IQuestionRubric;
    meta?: Record<string, unknown>;
}

export type IFormQuestion = IFormContentBase &
    IQuestionStructure & {
        type: "question";
        activeFeatures: FormQuestionFeature[];
    };

/** Bloco polimórfico de conteúdo de seção — question | title-description | image. */
export type IFormContent = IFormQuestion | IFormTitleDescription | IFormImage | IFormVideo;

export interface ISectionWeight {
    enabled: boolean;
    percentage: number;
    maxPoints: number;
}

export type SectionEndAction = "continue" | "submit";

/** O que acontece ao terminar a seção. `goto` só aponta para uma seção posterior. */
export type ISectionAction = { type: "continue" } | { type: "goto"; sectionId: string } | { type: "submit" };

export interface ISectionFlow {
    /** Avaliadas em ordem; a primeira cuja condição vale decide. */
    rules?: { when: IConditionGroup; then: ISectionAction }[];
    default: ISectionAction;
}

export interface IFormSection {
    id: string;
    title?: string;
    description?: string;
    order: number;
    content: IFormContent[];
    weight?: ISectionWeight;
    settings?: {
        shuffleQuestions?: boolean;
        showProgress?: boolean;
    };
    /** Legado (`continue`/`submit`): lido como `flow.default` quando não há `flow`. */
    endAction?: SectionEndAction;
    flow?: ISectionFlow;
}

export interface IForm {
    title: string;
    description?: string;
    sections: IFormSection[];
    theme?: IFormTheme;
    settings?: IFormSettings;
    scoring?: IFormScoringConfig;
    header?: IFormHeader;
    type: FormType;
    /** Obrigatório quando type === "event". Ref Academic_Event. */
    eventId?: Types.ObjectId | null;
    /** Obrigatório quando type === "single" — dono é o usuário, não o evento. */
    ownerId?: Types.ObjectId | null;
    /** Rastreabilidade da cópia — nunca vínculo funcional/vivo. */
    originFormId?: Types.ObjectId | null;
    /** Cópia de apresentação: hash do conteúdo da origem no momento da cópia. */
    originContentHash?: string | null;
    /** Cópia de apresentação com "Padronizar notas": escala/média originais, devolvidas ao desligar. */
    presentationGradeBackup?: { maxScore?: number | null; averageScore?: number | null; setAverageScore?: boolean | null } | null;
    isPublished: boolean;
    publishedBy?: Types.ObjectId | null;
    status: FormStatus;
    /** Snapshot renderizado do form — mesmo padrão de `image` (url + imageId). Geração/upload é tarefa futura. */
    formSnapshot?: { url: string; imageId: string | null; contentHash?: string | null; sourceHash?: string | null } | null;
    /** Link de visualização — só `type:"single"`. Índice esparso único no schema. */
    viewToken?: string | null;
    /**
     * Todo usuário que já editou este form ao menos uma vez (autosave/PATCH ou
     * sessão Yjs) — denormalizado, nunca decresce. Usado só como filtro
     * (`editedByMe` em `GET /forms/me?scope=project`), nunca exposto na saída
     * pública do form.
     */
    editorIds?: Types.ObjectId[];
    /**
     * Revisão com o form publicado (ver PLANO_REVISAO_FORM_EM_ANDAMENTO): `revision` sobe a cada revisão publicada (0 =
     * nunca revisado); `revisionState` = há uma revisão aberta (metadados leves, sempre na leitura); `revisionDraft` = o
     * rascunho em si (pesado, `select: false` — só os serviços de revisão e o Yjs o leem).
     */
    revision?: number;
    revisionState?: IFormRevisionState | null;
    revisionDraft?: IFormRevisionDraft | null;
}

export interface IFormRevisionState {
    startedAt: Date;
    startedById?: Types.ObjectId | null;
    /** As avaliações abertas do form foram bloqueadas (`lockReason: "form_revision"`) ao abrir a revisão. */
    pauseResponses: boolean;
}

/** O que a revisão edita: estrutura e pontuação. Título/descrição/tema/header seguem editáveis direto no form. */
export interface IFormRevisionDraft {
    sections: IFormSection[];
    scoring?: IFormScoringConfig;
    settings?: IFormSettings;
}

export type FormDocument = AuditableDocument<WithLifecycle<IForm>>;
