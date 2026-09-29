import { Server, Socket } from "socket.io";

export const reportRoom = (reportId: string) => `report:${reportId}`;

/**
 * Sem checagem de permissão aqui (diferente de `event.handler.ts`) — o id do
 * relatório já é opaco/não-adivinhável e a room só recebe status/URL
 * efêmera, nunca dado de negócio. Mesmo princípio de
 * `EditEventSocketProvider` no frontend: client idempotiza comparando
 * `updatedAt` local.
 */
export const subscribeReport = (_io: Server, socket: Socket, reportId: string) => {
    if (!reportId) return;
    socket.join(reportRoom(reportId));
};

export const unsubscribeReport = (_io: Server, socket: Socket, reportId: string) => {
    if (!reportId) return;
    socket.leave(reportRoom(reportId));
};
