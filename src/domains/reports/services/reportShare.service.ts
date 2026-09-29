import { createHash, randomBytes } from "crypto";
import { CreateReportShareInput } from "../dtos/reportShare.dto";
import * as reportRepo from "../repositories/report.repository";
import * as shareRepo from "../repositories/reportShareLink.repository";
import { reportStorageService } from "@resources/storage/services/reportStorage.service";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { BadRequestError, ForbiddenError, NotFoundError } from "@utils/errors";
import { CreateReportShareResponse } from "@app-types/features/report/report.types";
import { assertCanAccessReport } from "./reportStatus.service";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Só sobre relatório `persisted`, bloqueado se `restrictedSelfService`
 * (RDN §2/§10, spec técnica §8). `FRONTEND_BASE_URL` já é a env var
 * existente pro domínio do app (ver app.ts CORS).
 */
export const createReportShareService = async (
    reportId: string,
    input: CreateReportShareInput,
    requesterUid: string,
): Promise<CreateReportShareResponse> => {
    const report = await reportRepo.findReportById(reportId).lean().exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");
    // Sem isto, qualquer usuário autenticado que conhecesse o id gerava um link público.
    await assertCanAccessReport(report, requesterUid);
    if (report.status !== "persisted") throw new BadRequestError("Só relatórios persistidos podem ser compartilhados.");
    if (report.restrictedSelfService) {
        throw new ForbiddenError("Relatórios de geração restrita não podem ser compartilhados.");
    }

    const token = randomBytes(32).toString("hex");
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000);
    const createdBy = await resolveUserObjectId(requesterUid);

    const share = await shareRepo.createReportShareLink({
        reportId: report._id,
        tokenHash,
        status: "active",
        expiresAt,
        accessCount: 0,
        maxAccesses: input.maxAccesses ?? null,
        createdBy,
    });

    const baseUrl = (process.env.FRONTEND_BASE_URL ?? "").replace(/\/+$/, "");
    const shareUrl = `${baseUrl}/relatorio/${token}`;

    return {
        share: {
            id: String(share._id),
            reportId: String(share.reportId),
            status: share.status,
            expiresAt: share.expiresAt.toISOString(),
            accessCount: share.accessCount,
            maxAccesses: share.maxAccesses ?? null,
            createdAt: share.createdAt?.toISOString(),
        },
        shareUrl,
    };
};

export const revokeReportShareService = async (shareId: string, requesterUid: string) => {
    const share = await shareRepo.findReportShareLinkById(shareId);
    if (!share) throw new NotFoundError("Link de compartilhamento não encontrado.");
    if (share.status !== "active") throw new BadRequestError("Este link já não está mais ativo.");

    // Mesma régua de quem pode criar o link — checada contra o relatório DONO do
    // link (não o `:reportId` da URL, que o cliente controla).
    const report = await reportRepo.findReportById(String(share.reportId)).lean().exec();
    if (!report) throw new NotFoundError("Relatório não encontrado.");
    await assertCanAccessReport(report, requesterUid);

    const requesterObjectId = await resolveUserObjectId(requesterUid);
    return shareRepo.revokeReportShareLink(shareId, String(requesterObjectId));
};

/**
 * Resolve token público (RDN §10) — resposta genérica em qualquer falha
 * (não revela existência do token). Retorna signed URL de 30 min.
 */
export const resolvePublicReportShareService = async (token: string): Promise<{ downloadUrl: string }> => {
    const tokenHash = hashToken(token);
    const share = await shareRepo.findReportShareLinkByTokenHash(tokenHash);

    if (!share || share.status !== "active" || share.expiresAt <= new Date()) {
        throw new NotFoundError("Link inválido ou expirado.");
    }
    if (share.maxAccesses !== null && share.maxAccesses !== undefined && share.accessCount >= share.maxAccesses) {
        throw new NotFoundError("Link inválido ou expirado.");
    }

    const report = await reportRepo.findReportById(String(share.reportId)).lean().exec();
    if (!report || !report.storageKey) throw new NotFoundError("Link inválido ou expirado.");

    const willReachLimit = share.maxAccesses != null && share.accessCount + 1 >= share.maxAccesses;
    await shareRepo.incrementShareLinkAccess(share._id, willReachLimit);

    const downloadUrl = await reportStorageService.getSignedDownloadUrl(report.storageKey, 30 * 60);
    return { downloadUrl };
};
