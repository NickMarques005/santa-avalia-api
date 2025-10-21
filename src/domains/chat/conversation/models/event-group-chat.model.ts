import { EventGroupChatDocument, IEventGroupChat } from "@app-types/models/event-group-chat.model.types";
import mongoose, { Model, Schema, model } from "mongoose";

const EventGroupChatSchema = new Schema<EventGroupChatDocument>(
  {
    eventId: {
      type: String,
      required: true,
    },
    title: {
      type: String,
      required: true,
    },
    description: String,

    allowedReaderIds: {
      type: [String],
      default: [],
    },
    allowedWriterIds: {
      type: [String],
      default: [],
    },

    allowedReaderRoles: {
      type: [String],
      enum: ["avaliador", "gerente", "administrador"],
      default: [],
    },
    allowedWriterRoles: {
      type: [String],
      enum: ["avaliador", "gerente", "administrador"],
      default: [],
    },

    isPrivate: {
      type: Boolean,
      default: false,
    },

    createdBy: {
      type: String,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Índice para busca rápida de conversas por evento e título
EventGroupChatSchema.index({ eventId: 1, createdAt: -1 });

export const EventGroupChatModel: Model<EventGroupChatDocument> =
  mongoose.models.EventGroupChat || model<EventGroupChatDocument>("EventGroupChat", EventGroupChatSchema);
