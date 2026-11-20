import {
  INotification,
  NotificationDocument,
} from "@app-types/models/notification.model.types";
import { Schema, model, Types, Model } from "mongoose";

const BaseNotificationContentSchema = {
  redirectTo: { type: String },
  metadata: { type: Schema.Types.Mixed },
};

const FormContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    formId: { type: String, required: true },
    formTitle: String,
    action: {
      type: String,
      enum: ["message", "edit", "member_invite"],
      required: true,
    },
    sender: Schema.Types.Mixed,
    messagePreview: String,
    invite: Schema.Types.Mixed,
    changedFields: [String],
  },
  { _id: false },
);

const EventContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    eventId: { type: String, required: true },
    eventName: { type: String, required: true },
    eventDate: String,
    eventLocation: String,
    actor: Schema.Types.Mixed,
  },
  { _id: false },
);

const SolicitationContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    solicitationId: { type: String, required: true },
    solicitationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      required: true,
    },
    solicitationType: String,
    rejectionReason: String,
  },
  { _id: false },
);

const UpdateContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    version: { type: String, required: true },
    changelogUrl: String,
    important: Boolean,
  },
  { _id: false },
);

const AccountContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    action: {
      type: String,
      enum: [
        "account_created",
        "account_deactivated",
        "role_changed",
        "status_changed",
      ],
      required: true,
    },
    previousRole: String,
    newRole: String,
    newStatus: String,
  },
  { _id: false },
);

const INVITE_STATUS_VALUES = ["pending", "accepted", "rejected", "cancelled"];

const EventInvitationContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    invitationId: { type: String, required: true },
    eventId: { type: String, required: true },
    eventName: { type: String, required: true },
    invitedBy: { type: Schema.Types.Mixed, required: true },
    inviteStatus: { type: String, enum: INVITE_STATUS_VALUES, default: "pending" },
  },
  { _id: false },
);

const EventEntryRequestContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    invitationId: { type: String, required: true },
    eventId: { type: String, required: true },
    eventName: { type: String, required: true },
    requestedBy: { type: Schema.Types.Mixed, required: true },
    inviteStatus: { type: String, enum: INVITE_STATUS_VALUES, default: "pending" },
  },
  { _id: false },
);

const TaskContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    taskId: { type: String, required: true },
    taskTitle: { type: String, required: true },
    eventId: String,
    kind: { type: String, enum: ["assigned", "due_soon", "overdue"], required: true },
    assignedBy: Schema.Types.Mixed,
  },
  { _id: false },
);

const PresentationContentSchema = new Schema(
  {
    ...BaseNotificationContentSchema,
    presentationId: { type: String, required: true },
    presentationName: { type: String, required: true },
    actor: Schema.Types.Mixed,
  },
  { _id: false },
);

const ContentSchemaMap = {
  form: FormContentSchema,
  event: EventContentSchema,
  solicitation: SolicitationContentSchema,
  update: UpdateContentSchema,
  account: AccountContentSchema,
  event_invitation: EventInvitationContentSchema,
  event_entry_request: EventEntryRequestContentSchema,
  // "task" existe em NotificationType/NotificationContentMap desde a etapa de
  // Tasks, mas faltava aqui — sem isso, `type:"task"` falha a validação de
  // enum do schema e a notificação de designação de tarefa nunca persistia
  // (bug pré-existente, corrigido de passagem ao ligar Activity em notificações).
  task: TaskContentSchema,
  presentation: PresentationContentSchema,
};

const NotificationSchema = new Schema<NotificationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true },
    message: { type: String },
    type: { type: String, enum: Object.keys(ContentSchemaMap), required: true },
    content: { type: Schema.Types.Mixed, required: true },
    read: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    requiresAction: { type: Boolean, default: false },
    // Aviso do andamento do evento (política `liveOnly`): só aparece no painel do evento, nunca na lista global.
    liveOnly: { type: Boolean, default: false },
    // Gatilho da política: decide a aba da lista (resolveNotificationGroup).
    trigger: { type: String },
  },
  { timestamps: true },
);

NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, read: 1 });
NotificationSchema.index({ userId: 1, "content.eventId": 1, createdAt: -1 });

export const NotificationModel: Model<NotificationDocument> = model(
  "Notification",
  NotificationSchema,
);
