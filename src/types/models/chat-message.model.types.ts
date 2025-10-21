import { UserRoleType } from "@app-types/user/role.types";
import { WithDocument } from "./generic.model.types";
import { Document, Types } from "mongoose";

export type SenderRole = UserRoleType;

export interface IChatMessage {
  conversationId: string;
  senderId: string; // userId
  senderRole: SenderRole;
  audioUrl?: string;
  audioDuration?: string;
  content: string;
  isMarked?: boolean;
  readBy: string[]; // userIds que leram
  mentionedMessageId?: string;
  createdAt: Date;
  updatedAt?: Date;
}

export type ChatMessageWithId = IChatMessage & { _id: Types.ObjectId };

export type ChatMessageDocument = WithDocument<IChatMessage>;