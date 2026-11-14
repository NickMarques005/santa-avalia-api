import { Server, Socket } from "socket.io";
import * as PresentationSocketHandler from "../handlers/presentation.handler";

export const registerPresentationSocketEvents = (io: Server, socket: Socket) => {
    socket.on("subscribePresentation", (presentationId: string) =>
        void PresentationSocketHandler.subscribePresentation(io, socket, presentationId),
    );
    socket.on("unsubscribePresentation", (presentationId: string) =>
        PresentationSocketHandler.unsubscribePresentation(io, socket, presentationId),
    );
};
