import { Model, Schema, model } from "mongoose";
import { FormDocument, IFormSection } from "@app-types/models/form.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { lifecyclePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";

const choiceOptionItemSchema = new Schema(
    {
        id: { type: String, required: true },
        label: { type: String, required: true },
        imageUrl: String,
        imageId: { type: String, default: null },
        weight: {
            enabled: Boolean,
            points: Number,
            isCorrect: Boolean,
        },
    },
    { _id: false },
);

const inlineImageDataSchema = new Schema(
    {
        url: { type: String, required: true },
        imageId: { type: String, default: null },
        alignment: { type: String, enum: ["start", "center", "end"], required: true },
        width: Number,
        height: Number,
        caption: String,
        dimensions: {
            width: Number,
            height: Number,
            aspectRatio: Number,
        },
        alt: String,
    },
    { _id: false },
);

const videoDataSchema = new Schema(
    {
        videoId: { type: String, required: true },
        mimeType: { type: String, required: true },
        size: { type: Number, required: true },
        durationSec: { type: Number, required: true },
        codecWarning: Boolean,
        audioWarning: Boolean,
        alignment: { type: String, enum: ["start", "center", "end"] },
        width: Number,
        caption: String,
    },
    { _id: false },
);

const questionWeightSchema = new Schema(
    {
        enabled: { type: Boolean, required: true },
        percentage: { type: Number, required: true },
        maxPoints: { type: Number, required: true },
        scoringType: { type: String, enum: ["auto", "manual", "none"], required: true },
        manuallySetAt: { type: Number, required: false },
    },
    { _id: false },
);

const rubricLevelSchema = new Schema(
    {
        id: { type: String, required: true },
        label: { type: String, required: true },
        description: { type: String, required: true },
        points: { type: Number, required: true },
        order: { type: Number, required: true },
    },
    { _id: false },
);

const questionRubricSchema = new Schema(
    {
        enabled: { type: Boolean, required: true },
        levels: { type: [rubricLevelSchema], default: [] },
        requireJustification: { type: Boolean, required: true },
    },
    { _id: false },
);

const gridWeightConfigSchema = new Schema(
    {
        enabled: { type: Boolean, required: true },
        weights: { type: Schema.Types.Mixed, default: {} },
    },
    { _id: false },
);

const formConditionSchema = new Schema(
    {
        questionId: { type: String, required: true },
        operator: {
            type: String,
            enum: ["equals", "not_equals", "contains", "not_contains", "gt", "gte", "lt", "lte", "is_answered", "is_empty"],
            required: true,
        },
        // Ausente em is_answered/is_empty; em escolha é o id da opção.
        value: { type: Schema.Types.Mixed },
    },
    { _id: false },
);

const conditionGroupSchema = new Schema(
    {
        match: { type: String, enum: ["all", "any"], required: true },
        conditions: { type: [formConditionSchema], default: [] },
    },
    { _id: false },
);

const sectionActionSchema = new Schema(
    {
        type: { type: String, enum: ["continue", "goto", "submit"], required: true },
        sectionId: { type: String },
    },
    { _id: false },
);

const sectionFlowRuleSchema = new Schema(
    {
        when: { type: conditionGroupSchema, required: true },
        then: { type: sectionActionSchema, required: true },
    },
    { _id: false },
);

const sectionFlowSchema = new Schema(
    {
        rules: { type: [sectionFlowRuleSchema], default: undefined },
        default: { type: sectionActionSchema, required: true },
    },
    { _id: false },
);

/**
 * Bloco de conteúdo polimórfico de seção (`question` | `title-description` |
 * `image`) — mesmo padrão de schema único/não-discriminado já usado no
 * generalTemplatePlugin: os campos das 3 variantes convivem aqui como
 * opcionais, e `type` decide quais se aplicam. `validation`/`scale` ficam
 * `Mixed` porque a união muda de formato conforme o tipo de questão.
 */
export const formContentSchema = new Schema(
    {
        id: { type: String, required: true },
        order: { type: Number, required: true },
        type: { type: String, enum: ["question", "title-description", "image", "video"], required: true },
        activeFeatures: { type: [String], default: [] },

        // title-description / image
        title: String,
        description: String,

        // image
        image: inlineImageDataSchema,
        caption: String,

        // video (título/descrição acima; o arquivo fica no R2, aqui só a referência)
        video: videoDataSchema,

        // question (QuestionStructure)
        questionType: { type: String },
        question: String,
        isRequired: Boolean,
        hasInlineImage: Boolean,
        inlineImage: inlineImageDataSchema,
        placeholder: String,
        options: { type: [choiceOptionItemSchema], default: undefined },
        optionsConfig: {
            allowOther: Boolean,
            otherLabel: String,
            // Peso da opção "Outro" (id virtual `__other__` na pontuação).
            otherWeight: {
                enabled: Boolean,
                points: Number,
                isCorrect: Boolean,
            },
        },
        validation: Schema.Types.Mixed,
        scale: Schema.Types.Mixed,
        fileConfig: {
            maxFiles: Number,
            allowedTypes: [String],
            maxSizeMB: Number,
        },
        grid: {
            rows: [String],
            cols: [String],
        },
        gridWeights: gridWeightConfigSchema,
        min: Number,
        max: Number,
        step: Number,
        conditional: {
            visibleIf: { type: conditionGroupSchema, default: undefined },
        },
        weight: questionWeightSchema,
        rubric: questionRubricSchema,
        meta: Schema.Types.Mixed,
    },
    { _id: false },
);

export const formSectionSchema = new Schema<IFormSection>(
    {
        id: { type: String, required: true },
        title: { type: String },
        description: { type: String },
        order: { type: Number, required: true },
        content: { type: [formContentSchema], default: [] },
        weight: {
            enabled: Boolean,
            percentage: Number,
            maxPoints: Number,
            manuallySetAt: Number,
        },
        settings: {
            shuffleQuestions: Boolean,
            showProgress: Boolean,
        },
        endAction: { type: String, enum: ["continue", "submit"] },
        flow: { type: sectionFlowSchema, default: undefined },
    },
    { _id: false },
);

/**
 * Snapshot renderizado do form (Cloudinary, contexto "form-screenshot" —
 * captura client-side pelo dono/editor do form, ver
 * CONTEXT_UPLOAD_PERMISSIONS). Mesmo padrão de `image` em Project/Discipline
 * (url + imageId); move de temp pra permanente é feito em updateFormService.
 */
export const formSnapshotSchema = new Schema(
    {
        url: { type: String, required: true },
        imageId: { type: String, default: null },
        // Hash SHA-256 dos pixels renderizados (client-side) — usado pra
        // detectar quando uma nova captura é pixel-idêntica à atual (mudança
        // fora do recorte visível do thumbnail) e evitar subir/reter um asset
        // redundante. Ver `resolveFormSnapshotField` (syncSectionImages.helper.ts).
        contentHash: { type: String, default: null },
        // Hash do que foi desenhado (título/header/seções/tema) — o front pula a captura quando bate com o form atual.
        sourceHash: { type: String, default: null },
    },
    { _id: false },
);

export const formThemeSchema = new Schema(
    {
        color: {
            type: String,
            enum: ["blue", "purple", "wine", "red", "orange", "white", "green", "teal", "indigo", "yellow"],
        },
    },
    { _id: false },
);

export const formScoringSchema = new Schema(
    {
        enabled: Boolean,
        maxScore: Number,
        scale: {
            min: Number,
            max: Number,
        },
        autoDistribute: Boolean,
        showPointsPreview: Boolean,
    },
    { _id: false },
);

/** `title`/`description` são independentes de `Form.title`/`description` — ver IFormHeader. */
export const formHeaderSchema = new Schema(
    {
        title: String,
        description: String,
        bannerUrl: String,
        bannerImageId: { type: String, default: null },
        imageReferenceUrl: String,
        imageReferenceImageId: { type: String, default: null },
    },
    { _id: false },
);

export const formSettingsSchema = new Schema(
    {
        visibility: {
            type: String,
            enum: ["public", "private", "unlisted"],
            default: "private",
        },
        experience: {
            showQuestionNumbers: Boolean,
            oneQuestionPerPage: Boolean,
            showSectionProgress: Boolean,
            autoSaveDraft: Boolean,
            confirmBeforeSubmit: Boolean,
            shuffleQuestions: Boolean,
        },
        evaluation: {
            scoringMode: { type: String, enum: ["none", "enabled"] },
            maxScore: Number,
            setAverageScore: Boolean,
            averageScore: Number,
            requireJustificationBelowAverage: Boolean,
            showWeightsToEvaluator: Boolean,
            allowGeneralComment: Boolean,
            requireManualFinalGrade: Boolean,
        },
        submission: {
            mode: { type: String, enum: ["single", "singleWithRevision", "multiple"] },
            allowSubmissionAfterEvent: Boolean,
            confirmationMessage: String,
        },
        reports: {
            includeComments: Boolean,
            aggregationMethod: { type: String, enum: ["mean", "median", "trimmedMean", "weightedMean"] },
            showScoreBreakdownByCriteria: Boolean,
            generateComparativeCharts: Boolean,
        },
        notifications: {
            notifyOnSubmission: Boolean,
            notifyOnBelowAverage: Boolean,
            channel: { type: String, enum: ["inApp", "email", "both"] },
        },
    },
    { _id: false },
);

const formSchema = new Schema<FormDocument>(
    {
        title: { type: String, required: true },
        description: { type: String },
        sections: { type: [formSectionSchema], default: [] },
        theme: formThemeSchema,
        settings: formSettingsSchema,
        scoring: formScoringSchema,
        header: formHeaderSchema,
        type: {
            type: String,
            enum: ["single", "event", "presentation"],
            required: true,
        },
        // Obrigatório quando type === "event" — validado no service, não no schema
        // (schema fica permissivo o bastante pra servir os 3 tipos de type).
        eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", default: null },
        // Obrigatório quando type === "single".
        ownerId: { type: Schema.Types.ObjectId, ref: "User", default: null },
        // Só rastreabilidade — nunca vínculo funcional/vivo.
        originFormId: { type: Schema.Types.ObjectId, ref: "Form", default: null },
        // Cópia de apresentação: hash do conteúdo da origem quando a cópia foi feita (detecta "desatualizada").
        originContentHash: { type: String, default: null },
        // Cópia de apresentação com "Padronizar notas": escala/média originais, devolvidas ao desligar.
        presentationGradeBackup: {
            type: new Schema({ maxScore: Number, averageScore: Number, setAverageScore: Boolean }, { _id: false }),
            default: null,
        },
        isPublished: { type: Boolean, default: false },
        publishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
        status: {
            type: String,
            enum: ["draft", "published", "archived", "closed"],
            default: "draft",
        },
        formSnapshot: { type: formSnapshotSchema, default: null },
        // Link de visualização — só forms `type:"single"` (validado no service).
        // Índice esparso único: só entra no índice quando o campo existe, então
        // múltiplos forms sem link (ausente) não colidem na unicidade.
        // Sem `default`: se tivesse default null, o campo seria persistido como
        // null em todo form, entrando no índice esparso e colidindo entre si.
        viewToken: { type: String },
        // Denormalizado — todo usuário que já editou este form (RDN Fase O, §3).
        editorIds: { type: [Schema.Types.ObjectId], ref: "User", default: [] },
        // Revisão com o form publicado — ver IForm.revision/revisionState/revisionDraft.
        revision: { type: Number, default: 0 },
        revisionState: {
            type: new Schema(
                {
                    startedAt: { type: Date, required: true },
                    startedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
                    pauseResponses: { type: Boolean, default: false },
                },
                { _id: false },
            ),
            default: null,
        },
        // Pesado e interno ao builder: nunca vai nas leituras comuns (avaliador, listagens) — só com `+revisionDraft`.
        revisionDraft: {
            type: new Schema(
                {
                    sections: { type: [formSectionSchema], default: [] },
                    settings: formSettingsSchema,
                    scoring: formScoringSchema,
                },
                { _id: false },
            ),
            default: null,
            select: false,
        },
    },
    { timestamps: true }
);

formSchema.plugin(lifecyclePlugin);
formSchema.plugin(auditPlugin);

formSchema.index({ type: 1 });
formSchema.index({ eventId: 1 });
formSchema.index({ ownerId: 1 });
formSchema.index({ "settings.visibility": 1, type: 1 });
formSchema.index({ viewToken: 1 }, { unique: true, sparse: true });
formSchema.index({ editorIds: 1 });
// Suporta o feed de "editados recentemente" (janela de 48h + exclusões de status/visibility).
formSchema.index({ updatedAt: -1 });

export const FormModel: Model<FormDocument> = model<FormDocument>("Form", formSchema);
