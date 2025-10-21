import { ChatMessageModel } from "../models/chat-message.model";
import { ChatMessageWithId, IChatMessage } from "@app-types/models/chat-message.model.types";

// Criação de mensagem
export const createNewMessage = async (
  data: Partial<IChatMessage>
): Promise<ChatMessageWithId> => {
  const createdDoc = await ChatMessageModel.create(data);
  return createdDoc.toObject();
};

// Buscar mensagens por conversa (com paginação)
export const findMessagesByConversation = async (
  conversationId: string,
  page: number = 0,
  limit: number = 40
): Promise<ChatMessageWithId[]> => {
  const skip = page * limit;
  return await ChatMessageModel.find({ conversationId })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean<ChatMessageWithId[]>();
};

// Buscar mensagem por ID
export const findMessageById = async (id: string): Promise<ChatMessageWithId | null> => {
  return await ChatMessageModel.findById(id).lean<ChatMessageWithId>();
};

// Buscar mensagens marcadas
export const findMarkedMessagesByConversation = async (
  conversationId: string
): Promise<ChatMessageWithId[]> => {
  return await ChatMessageModel.find({
    conversationId,
    isMarked: true,
  })
    .sort({ createdAt: -1 })
    .lean<ChatMessageWithId[]>();
};
