import { Server, Socket } from "socket.io";
import { chatMessageService, formatAllMessages } from "@domains/chat/message/services/chat-message.service";

export const joinRoom = async (io: Server, socket: Socket, { room, userId }: any) => {
  socket.join(room);
  socket.data.userId = userId;
  console.log(`(SOCKET) Usuário ${userId} entrou na sala: ${room}.`);
};

export const sendMessage = async (io: Server, socket: Socket, newMessage: any) => {
  try {
    const savedMessage = await chatMessageService.createChatMessage(newMessage);
    const formatted = await formatAllMessages([savedMessage]);
    io.to(newMessage.conversationId).emit("receiveMessage", formatted[0]);
  } catch (err) {
    console.error("Erro ao enviar mensagem:", err);
  }
};

export const leaveRoom = async (io: Server, socket: Socket, { room }: any) => {
  socket.leave(room);
};

export const getMessages = async (io: Server, socket: Socket, { conversationId, page }: any) => {
  try {
    const limit = 40;
    const messages = await chatMessageService.findMessagesByConversation(conversationId, page, limit);
    const formatted = await formatAllMessages(messages);
    socket.emit("messagesLoaded", formatted);
  } catch (err) {
    console.error("Erro ao carregar mensagens:", err);
  }
};
