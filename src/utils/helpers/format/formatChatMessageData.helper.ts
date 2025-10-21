import { ChatMessageData } from "@app-types/features/chat/chat-message.types";
import { IChatMessage } from "@app-types/models/chat-message.model.types";

/*
export const formatChatMessage = async (message: IChatMessage): Promise<ChatMessageData> => {
  const senderUser = await getUserInfo(message.sender);
  const mentionedMessage = message.mentionedMessageId
    ? await findAndFormatMentionedMessage(message.mentionedMessageId)
    : null;

  return {
    id: message._id?.toString() || "",
    conversationId: message.conversationId,
    sender: {
      id: senderUser._id,
      name: senderUser.name,
      avatarUrl: senderUser.avatarUrl,
      role: senderUser.role,
    },
    content: message.content,
    audioUrl: message.audioUrl,
    duration: message.duration,
    mentionedMessage,
    readBy: message.readBy,
    isMarked: message.isMarked,
    createdAt: message.createdAt.toISOString(),
    updatedAt: message.updatedAt?.toISOString(),
  };
}*/