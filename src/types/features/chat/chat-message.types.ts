import { UserRoleType } from "@app-types/user/role.types";

export type SenderRole = UserRoleType

export interface ChatSender {
  id: string;
  name: string;
  avatarUrl?: string;
  role: SenderRole;
}

export interface MentionedMessageData {
  id: string;
  sender: ChatSender;
  content: string;
  createdAt: string;
}

export interface ChatMessageData {
  id: string;
  conversationId: string;
  sender: ChatSender;
  content: string;
  audioUrl?: string;
  audioDuration?: string;
  mentionedMessage?: MentionedMessageData;
  readBy: string[];
  isMarked?: boolean;
  createdAt: string;
  updatedAt?: string;
}