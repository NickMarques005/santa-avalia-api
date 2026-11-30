// Consultas usadas por reportPurge.service (extraídas do service: só acesso a dados, sem regra).
import { ReportShareLinkModel } from "../models/reportShareLink.model";
import { ReportModel } from "../models/report.model";

export const deleteReportShareLinksForPurgeReports = (ids: unknown[]) =>
    ReportShareLinkModel.deleteMany({ reportId: { $in: ids } }).exec();

export const deleteReportsForPurgeReports = (ids: unknown[]) =>
    ReportModel.deleteMany({ _id: { $in: ids } }).exec();
