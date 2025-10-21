import { Server, Socket } from "socket.io";
import * as ChatHandler from "../handlers/chat.handler";

export const registerChatEvents = (io: Server, socket: Socket) => {
  socket.on("joinRoom", (payload) => ChatHandler.joinRoom(io, socket, payload));
  socket.on("sendMessage", (msg) => ChatHandler.sendMessage(io, socket, msg));
  socket.on("leaveRoom", (data) => ChatHandler.leaveRoom(io, socket, data));
  socket.on("getMessages", (data) => ChatHandler.getMessages(io, socket, data));
};
