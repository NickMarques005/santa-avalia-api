import { Types } from "mongoose";
import { ReportShareLinkModel } from "../models/reportShareLink.model";
import { IReportShareLink } from "@app-types/models/reportShareLink.model.types";

export const createReportShareLink = (payload: Partial<IReportShareLink> & { createdBy?: Types.ObjectId | null }) =>
    ReportShareLinkModel.create(payload);

export const findReportShareLinkByTokenHash = (tokenHash: string) => ReportShareLinkModel.findOne({ tokenHash }).exec();

export const findReportShareLinkById = (id: string) => ReportShareLinkModel.findById(id);

export const findActiveShareLinksByReportId = (reportId: string) =>
    ReportShareLinkModel.find({ reportId, status: "active" }).lean().exec();

export const findShareLinksByReportId = (reportId: string) =>
    ReportShareLinkModel.find({ reportId }).sort({ createdAt: -1 }).lean().exec();

export const incrementShareLinkAccess = (id: Types.ObjectId, nowUsed: boolean) =>
    ReportShareLinkModel.findByIdAndUpdate(
        id,
        {
            $inc: { accessCount: 1 },
            ...(nowUsed ? { $set: { status: "used", usedAt: new Date() } } : {}),
        },
        { new: true },
    ).exec();

export const revokeReportShareLink = (id: string, revokedById: string) =>
    ReportShareLinkModel.findByIdAndUpdate(
        id,
        { $set: { status: "revoked", revokedAt: new Date(), revokedById } },
        { new: true },
    ).exec();

/** `cleanup-expired-share-links`, diário (RDN §13). */
export const findExpiredActiveShareLinks = (now: Date) =>
    ReportShareLinkModel.find({ status: "active", expiresAt: { $lte: now } }).exec();
