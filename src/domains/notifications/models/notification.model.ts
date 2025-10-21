import { INotification, NotificationDocument } from "@app-types/models/notification.model.types";
import { Schema, model, Types, Model } from "mongoose";

const BaseNotificationContentSchema = {
  redirectTo: { type: String },
  metadata: { type: Schema.Types.Mixed },
};

const ChatContentSchema = new Schema({
  ...BaseNotificationContentSchema,
  sender: { type: Schema.Types.Mixed, required: true },
  messagePreview: String,
  conversationId: { type: String, required: true },
}, { _id: false });

const FormContentSchema = new Schema({
  ...BaseNotificationContentSchema,
  formId: { type: String, required: true },
  formTitle: String,
  action: { type: String, enum: ["message", "edit", "member_invite"], required: true },
  sender: Schema.Types.Mixed,
  messagePreview: String,
  invite: Schema.Types.Mixed,
  changedFields: [String],
}, { _id: false });

const EventContentSchema = new Schema({
  ...BaseNotificationContentSchema,
  eventId: { type: String, required: true },
  eventName: { type: String, required: true },
  eventDate: { type: String, required: true },
  eventLocation: String,
}, { _id: false });

const SolicitationContentSchema = new Schema({
  ...BaseNotificationContentSchema,
  solicitationId: { type: String, required: true },
  solicitationStatus: { type: String, enum: ["pending", "approved", "rejected"], required: true },
}, { _id: false });

const UpdateContentSchema = new Schema({
  ...BaseNotificationContentSchema,
  version: { type: String, required: true },
  changelogUrl: String,
  important: Boolean,
}, { _id: false });

const ContentSchemaMap = {
  chat: ChatContentSchema,
  form: FormContentSchema,
  event: EventContentSchema,
  solicitation: SolicitationContentSchema,
  update: UpdateContentSchema,
};

const NotificationSchema = new Schema<NotificationDocument>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  title: { type: String, required: true },
  message: { type: String },
  type: { type: String, enum: Object.keys(ContentSchemaMap), required: true },
  content: { type: Schema.Types.Mixed, required: true },
  new: { type: Boolean, default: true },
}, { timestamps: true });

export const NotificationModel: Model<NotificationDocument> = model("Notification", NotificationSchema);
