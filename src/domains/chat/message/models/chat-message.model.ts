import { ChatMessageDocument } from "@app-types/models/chat-message.model.types";
import mongoose, { Model, Schema, model } from "mongoose";

const ChatMessageSchema = new Schema<ChatMessageDocument>(
  {
    conversationId: { type: String, required: true },
    senderId: { type: String, required: true },
    senderRole: { 
      type: String, 
      enum: ["avaliador", "gerente", "administrador"], // seus valores exatos
      required: true 
    },
    content: { type: String, required: true },
    audioUrl: { type: String },
    audioDuration: { type: String },
    readBy: { type: [String], default: [] },
    mentionedMessageId: { type: String },
    isMarked: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

ChatMessageSchema.index({ conversationId: 1, createdAt: -1 });
ChatMessageSchema.index({ conversationId: 1, isMarked: 1 });

export const ChatMessageModel: Model<ChatMessageDocument> =  model<ChatMessageDocument>("Chat_Message", ChatMessageSchema);