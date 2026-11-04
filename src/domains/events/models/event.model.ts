import mongoose, { Schema, Model } from "mongoose";
import { lifecyclePlugin } from "@resources/database/mongo/plugins/lifycycle.plugin";
import { auditPlugin } from "@resources/database/mongo/plugins/audit.plugin";
import { AcademicEventDocument } from "@app-types/models/event.model.types";

// SUB-SCHEMAS

/* Slot meta */
const SlotMetaSchema = new Schema(
  {
    title: { type: String, default: null },
    description: { type: String, default: null },
    location: { type: String, default: null },
    isVirtual: { type: Boolean, default: false },
  },
  { _id: false }
);

/* BaseSlot */
const BaseSlotSchema = new Schema(
  {
    id: { type: String, required: true },
    recurrence: {
      type: String,
      enum: ["single", "daily", "weekly"],
      required: true,
    },
    startTime: { type: String, required: true }, // "HH:mm"
    endTime: { type: String, required: true }, // "HH:mm"
    timezone: { type: String, default: null },
    effectiveStartDate: { type: String, default: null }, // "YYYY-MM-DD"
    effectiveEndDate: { type: String, default: null },
    interval: { type: Number, default: 1 },
    weekdays: { type: [Number], default: [] }, // 0..6
    excludedDates: { type: [String], default: [] },
    includedDates: { type: [String], default: [] },
    meta: { type: SlotMetaSchema, default: null },
  },
  { _id: false }
);

/**
 * SlotSchema
 * - Reusa BaseSlotSchema.obj (o objeto de definição do schema) e adiciona `date`.
 * - Faz validação: se recurrence === "single" então date é obrigatório.
 */
const SlotSchema = new Schema(
  {
    // spread dos paths do BaseSlot
    ...((BaseSlotSchema as any).obj || {}),
    // campo específico do single slot
    date: { type: String, default: null }, // "YYYY-MM-DD" — exigido se recurrence === 'single'
  },
  { _id: false }
);

// validação por documento de slot (executa antes do save)
SlotSchema.pre("validate", function (next) {
  const doc: any = this;
  if (doc.recurrence === "single" && !doc.date) {
    return next(
      new Error(
        "Slot validation: 'date' is required when recurrence === 'single'"
      )
    );
  }
  // se weekly obrigar weekdays? (opcional)
  if (
    doc.recurrence === "weekly" &&
    (!Array.isArray(doc.weekdays) || doc.weekdays.length === 0)
  ) {
    return next(
      new Error(
        "Slot validation: 'weekdays' must be provided for recurrence === 'weekly'"
      )
    );
  }
  return next();
});

/* EventPeriod (contains slots using the unified SlotSchema) */
const EventPeriodSchema = new Schema(
  {
    id: { type: String, default: null },
    startDate: { type: String, default: null },
    endDate: { type: String, default: null },
    timezone: { type: String, default: null },
    slots: { type: [SlotSchema], default: [] }, // usa SlotSchema que já valida single/weekly
    excludedDates: { type: [String], default: [] },
    meta: {
      name: { type: String, default: null },
      description: { type: String, default: null },
      defaultLocation: { type: String, default: null },
    },
  },
  { _id: false }
);

/* Localização & Imagem sub-schemas */
const EventLocationSchema = new Schema(
  {
    name: { type: String, default: null },
    address: { type: String, default: null },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
  },
  { _id: false }
);

const EventImageSchema = new Schema(
  {
    url: { type: String, required: true },
    imageId: { type: String, default: null },
  },
  { _id: false }
);

// LIFECYCLE (Fase 2) — estado operacional do agendador/transições
const EventLifecycleSchema = new Schema(
  {
    startEffectsDoneAt: { type: Date, default: null },
    endEffectsDoneAt: { type: Date, default: null },
    rankFrozenAt: { type: Date, default: null },
    resultsPublishedAt: { type: Date, default: null },
    resultsPublishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    resultsNoticeSentAt: { type: Date, default: null },
    jobsSyncedAt: { type: Date, default: null },
    lastTransitionError: {
      type: new Schema(
        {
          kind: { type: String, enum: ["start", "complete"], required: true },
          message: { type: String, required: true },
          at: { type: Date, required: true },
          attempts: { type: Number, default: 1 },
        },
        { _id: false },
      ),
      default: null,
    },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, default: null },
    lastExtension: {
      type: new Schema(
        {
          previousEndAt: { type: Date, required: true },
          newEndAt: { type: Date, required: true },
          reason: { type: String, required: true },
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { _id: false },
);

// ACADEMIC EVENT SCHEMA
const AcademicEventSchema = new Schema<AcademicEventDocument>(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true },
    slugHistorico: { type: [String], default: [] },
    shortDescription: { type: String, default: "" },
    description: { type: String, default: "" },
    period: { type: EventPeriodSchema, default: null },
    // Derivados de period/slots — recalculados em toda escrita que altera period
    // (ver effectiveEventDates.helper.ts). Nunca setados manualmente.
    effectiveStartAt: { type: Date, default: null },
    effectiveEndAt: { type: Date, default: null },
    // Ciclo de vida (Fase 2) — ver IAcademicEvent. Zerados ao despublicar.
    extendedEndAt: { type: Date, default: null },
    actualStartAt: { type: Date, default: null },
    actualEndAt: { type: Date, default: null },
    lifecycle: { type: EventLifecycleSchema, default: () => ({}) },
    location: { type: EventLocationSchema, default: null },
    image: { type: EventImageSchema, default: null },
    organizerIds: [{ type: Schema.Types.ObjectId, ref: "User", default: [] }],
    memberIds: [{ type: Schema.Types.ObjectId, ref: "User", default: [] }],
    disciplineIds: [
      { type: Schema.Types.ObjectId, ref: "Discipline", default: [] },
    ],
    projectIds: [{ type: Schema.Types.ObjectId, ref: "Project", default: [] }],
    settings: { type: Schema.Types.Mixed, default: {} },
    isPublished: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
    isFeatured: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["draft", "upcoming", "in_progress", "closed", "completed", "cancelled"],
      default: "draft",
    },
    // Idempotência dos toasts de marco/fase concluídos (EventMainTask) — ver IAcademicEvent.
    completedMainTasks: { type: [String], default: [] },
    completedMainPhases: { type: [Number], default: [] },
  },
  { timestamps: true }
);

// PLUGINS
AcademicEventSchema.plugin(lifecyclePlugin);
AcademicEventSchema.plugin(auditPlugin);

// ÍNDICES

// Índices simples
AcademicEventSchema.index({ name: 1 });
AcademicEventSchema.index({ slug: 1 }, { unique: true, background: true });
AcademicEventSchema.index({ slugHistorico: 1 });
AcademicEventSchema.index({ isPublished: 1 });
AcademicEventSchema.index({ isFeatured: 1 });
AcademicEventSchema.index({ status: 1 });
AcademicEventSchema.index({ effectiveStartAt: 1 });
// Reconciliador do ciclo de vida (Fase 2): "upcoming com início vencido" / "in_progress com fim vencido".
// Parciais por isPublished — as queries do reconciliador SEMPRE filtram isPublished:true para usá-los.
AcademicEventSchema.index(
  { status: 1, effectiveStartAt: 1 },
  { partialFilterExpression: { isPublished: true }, name: "lifecycle_status_start" },
);
AcademicEventSchema.index(
  { status: 1, effectiveEndAt: 1 },
  { partialFilterExpression: { isPublished: true }, name: "lifecycle_status_end" },
);

// Índices de relacionamento (arrays)
AcademicEventSchema.index({ organizerIds: 1 });
// "Colaboradores recentes": varredura dos eventos mais novos por cursor (createdAt, _id).
AcademicEventSchema.index({ createdAt: -1, _id: -1 });
AcademicEventSchema.index({ memberIds: 1 });
AcademicEventSchema.index({ disciplineIds: 1 });
AcademicEventSchema.index({ projectIds: 1 });

// Índices compostos
AcademicEventSchema.index({ organizerIds: 1, isPublished: 1 });

// Índice de texto (busca full-text)
AcademicEventSchema.index({
  name: "text",
  shortDescription: "text",
  description: "text",
});

//  EXPORT MODEL
export const AcademicEventModel: Model<AcademicEventDocument> =
  mongoose.model<AcademicEventDocument>("Academic_Event", AcademicEventSchema);