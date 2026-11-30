import { Types } from "mongoose";
import { AuditableDocument } from "../../../types/mongoose/auditableDocument.types";

export const REPORT_SHARE_STATUSES = ["active", "used", "expired", "revoked"] as const;
export type ReportShareStatus = (typeof REPORT_SHARE_STATUSES)[number];

export interface IReportShareLink {
    reportId: Types.ObjectId;
    /** SHA-256 do token — o token em claro nunca é persistido. */
    tokenHash: string;
    status: ReportShareStatus;
    /** Default now()+7d, máximo now()+30d (validado no DTO). */
    expiresAt: Date;
    accessCount: number;
    maxAccesses?: number | null;
    usedAt?: Date | null;
    revokedAt?: Date | null;
    revokedById?: Types.ObjectId | null;
    createdAt?: Date;
    updatedAt?: Date;
}

export type ReportShareLinkDocument = AuditableDocument<IReportShareLink>;
