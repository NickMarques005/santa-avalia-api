import { Server, Socket } from "socket.io";
import * as ReportSocketHandler from "../handlers/report.handler";

export const registerReportSocketEvents = (io: Server, socket: Socket) => {
    socket.on("subscribeReport", (reportId: string) => ReportSocketHandler.subscribeReport(io, socket, reportId));
    socket.on("unsubscribeReport", (reportId: string) => ReportSocketHandler.unsubscribeReport(io, socket, reportId));
};
