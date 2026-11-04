import { Model, Schema, model } from "mongoose";
import {
    EvaluationDocument,
    EVALUATION_GRADE_SOURCES,
    EVALUATION_STATUSES,
    IEvaluationAnswer,
} from "@app-types/models/evaluation.model.types";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";

const rubricResponseDataSchema = new Schema(
    {
        selectedLevelId: { type: String, required: true },
        levelLabel: { type: String, required: true },
        points: { type: Number, required: true },
        justification: { type: String },
    },
    { _id: false },
);

const questionScoringDataSchema = new Schema(
    {
        questionId: { type: String, required: true },
        rubric: rubricResponseDataSchema,
        manualScore: {
            points: Number,
            justification: String,
        },
    },
    { _id: false },
);

/**
 * `answer` é polimórfico (QuestionResponseValue do frontend — string | number
 * | boolean | string[] | grid maps | null) — Mixed pelo mesmo motivo de
 * `validation`/`scale` em Form.model.ts.
 */
const evaluationAnswerSchema = new Schema<IEvaluationAnswer>(
    {
        questionId: { type: String, required: true },
        sectionId: { type: String, required: true },
        questionType: { type: String, required: true },
        answer: Schema.Types.Mixed,
        scoringData: questionScoringDataSchema,
        notes: String,
    },
    { _id: false },
);

const evaluationAttachmentSchema = new Schema(
    {
        id: { type: String, required: true },
        questionId: { type: String, required: true },
        name: { type: String, required: true },
        size: { type: Number, required: true },
        mimeType: { type: String, required: true },
        uploadedAt: { type: Date, default: Date.now },
    },
    { _id: false },
);

const evaluationSchema = new Schema<EvaluationDocument>(
    {
        contextType: { type: String, enum: ["event", "presentation"], required: true },
        // Obrigatório/exclusivo por contextType — validado no DTO (superRefine), não aqui.
        eventId: { type: Schema.Types.ObjectId, ref: "Academic_Event", default: null },
        presentationId: { type: Schema.Types.ObjectId, ref: "Presentation", default: null },
        formId: { type: Schema.Types.ObjectId, ref: "Form", required: true },
        projectId: { type: Schema.Types.ObjectId, required: true },
        formAssignmentId: { type: Schema.Types.ObjectId, required: true },
        evaluatorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
        round: { type: Number, required: true, default: 1 },
        answers: { type: [evaluationAnswerSchema], default: [] },
        attachments: { type: [evaluationAttachmentSchema], default: [] },
        generalFeedback: { type: String },
        status: { type: String, enum: EVALUATION_STATUSES, required: true, default: "scheduled" },
        // Snapshot de FormAssignedEvaluator.scheduledAt — só contexto Evento.
        scheduledAt: { type: Date, default: null },
        lockedAt: { type: Date, default: null },
        lockedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
        discarded: { type: Boolean, default: false },
        discardedAt: { type: Date, default: null },
        discardedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
        discardReason: { type: String, default: null },
        // Marcadores de "já avisei" dos avisos ao avaliador (Fase 4a-7): o Mongo é a fonte da verdade e o varredor
        // reivindica atomicamente (só quem grava o marcador envia) — sobrevive a Redis zerado e a várias instâncias.
        /** #15 — a janela da sessão abriu e o avaliador já foi avisado. */
        availableNotifiedAt: { type: Date, default: null },
        /** #16 — último lembrete de pendências que incluiu esta avaliação. */
        pendingReminderSentAt: { type: Date, default: null },
        startedLate: { type: Boolean, default: false },
        // Momento do envio (`completed`); `null` enquanto não enviada e ao reabrir. Avaliações antigas não têm — leitores caem em `updatedAt`.
        submittedAt: { type: Date, default: null },
        finalGrade: { type: Number, default: null },
        // `null` precisa constar no enum: o validador do Mongoose rejeita null em enum de String que não o liste.
        finalPercentage: { type: Number, default: null },
        gradeSource: { type: String, enum: [...EVALUATION_GRADE_SOURCES, null], default: null },
    },
    { timestamps: true },
);

evaluationSchema.plugin(auditPlugin);

evaluationSchema.index({ eventId: 1 });
evaluationSchema.index({ presentationId: 1 });
evaluationSchema.index({ projectId: 1, formAssignmentId: 1, round: 1 });
evaluationSchema.index({ evaluatorId: 1 });
// Contagem por formulário (respostas na gestão, trava de excluir/arquivar) — sem isso era varredura da collection.
evaluationSchema.index({ formId: 1, status: 1 });
// 1 Evaluation por (avaliador, vínculo, round) — bulk-create/round-open nunca duplica.
evaluationSchema.index({ formAssignmentId: 1, evaluatorId: 1, round: 1 }, { unique: true });

export const EvaluationModel: Model<EvaluationDocument> = model<EvaluationDocument>("Evaluation", evaluationSchema);
