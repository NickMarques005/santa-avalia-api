import { Job } from "bullmq";
import { ReportShareLinkModel } from "@domains/reports/models/reportShareLink.model";
import * as shareRepo from "@domains/reports/repositories/reportShareLink.repository";

/** `active` com `expiresAt` vencido -> `expired` (RDN §13). */
export const cleanupExpiredShareLinksProcessor = async (_job: Job) => {
    const expired = await shareRepo.findExpiredActiveShareLinks(new Date());
    if (expired.length === 0) return;

    await ReportShareLinkModel.updateMany(
        { _id: { $in: expired.map((s) => s._id) } },
        { $set: { status: "expired" } },
    ).exec();

    console.log(`🧹 (reports) ${expired.length} magic link(s) expirado(s) marcado(s).`);
};
