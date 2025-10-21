import { Server } from "socket.io";

export const isUserConnected = (io: Server, room: string): boolean => {
  const sockets = io.of("/").adapter.rooms.get(room);
  return !!sockets && sockets.size > 0;
};