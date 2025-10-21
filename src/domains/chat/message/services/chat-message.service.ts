import {
  findMessagesByConversation,
  createNewMessage,
  findMessageById,
  findMarkedMessagesByConversation,
} from "../repositories/chat-message.repository";

import { ChatMessageWithId, IChatMessage } from "@app-types/models/chat-message.model.types";
import { userService } from "@domains/users/services/user.service";

export const createChatMessage = async (data: Partial<IChatMessage>): Promise<ChatMessageWithId> => {
  const message = await createNewMessage(data);
  return message;
};

export const findMessagesByConversationService = async (
  conversationId: string,
  page = 0,
  limit = 40
): Promise<ChatMessageWithId[]> => {
  return await findMessagesByConversation(conversationId, page, limit);
};

export const formatAllMessages = async (
  messages: ChatMessageWithId[]
) => {
  return await Promise.all(
    messages.map(async (msg) => {
      const senderPreview = await userService.getAppUser(msg.senderId);

      let mentionedMessage = null;
      if (msg.mentionedMessageId) {
        const mentioned = await findMessageById(msg.mentionedMessageId);
        if (mentioned) {
          const mentionedSender = await userService.getAppUser(mentioned.senderId);
          mentionedMessage = {
            id: mentioned._id?.toString(),
            content: mentioned.content,
            sender: mentionedSender,
          };
        }
      }

      return {
        id: msg._id?.toString(),
        content: msg.content,
        sender: senderPreview,
        audioUrl: msg.audioUrl,
        audioDuration: msg.audioDuration,
        isMarked: msg.isMarked,
        createdAt: msg.createdAt,
        mentionedMessage,
      };
    })
  );
};

export const chatMessageService = {
  createChatMessage,
  findMessagesByConversation: findMessagesByConversationService,
  findMarkedMessagesByConversation,
  formatAllMessages,
};