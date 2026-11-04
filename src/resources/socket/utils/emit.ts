import { Server } from "socket.io";

export const emitToRoom = (io: Server, room: string, event: string, data: any) => {
  io.to(room).emit(event, data);
};

/** Um único broadcast para a união das rooms (o socket.io deduplica quem está em mais de uma). */
export const emitToRooms = (io: Server, rooms: string[], event: string, data: any) => {
  if (rooms.length === 0) return;
  io.to(rooms).emit(event, data);
};
