import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Client } from "../config/r2Client.config";
import { ReportType, ReportFormatType } from "@app-types/models/report.model.types";

const CONTENT_TYPE_BY_FORMAT: Record<ReportFormatType, string> = {
    pdf: "application/pdf",
    csv: "text/csv",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const bucket = () => process.env.R2_BUCKET_NAME!;

/**
 * Prefixo por origem, seguindo o filtro mínimo obrigatório do tipo (RDN
 * Relatórios §2/§11, spec técnica §6). Distinto de `CONTEXT_FOLDER_MAP`
 * (storagePaths.types.ts) — aquele é só para os assets de imagem do app,
 * este bucket lógico é exclusivo de arquivos de relatório.
 */
export const buildReportStorageKey = (
    reportId: string,
    type: ReportType,
    format: ReportFormatType,
    filters: { eventId?: string | null; projectId?: string | null; evaluationId?: string | null },
): string => {
    if (type === "evaluation" && filters.evaluationId) {
        return `evaluations/${filters.evaluationId}/${reportId}-${type}.${format}`;
    }
    if (type === "project" && filters.projectId) {
        return `projects/${filters.projectId}/${reportId}-${type}.${format}`;
    }
    // event | comparative
    return `events/${filters.eventId}/${reportId}-${type}.${format}`;
};

export const reportStorageService = {
    /** Upload do arquivo final gerado pelo worker `generate-report`, persistido no R2. */
    async uploadReportFile(key: string, buffer: Buffer, format: ReportFormatType): Promise<void> {
        await r2Client.send(
            new PutObjectCommand({
                Bucket: bucket(),
                Key: key,
                Body: buffer,
                ContentType: CONTENT_TYPE_BY_FORMAT[format],
            }),
        );
    },

    /** Signed URL de download — nunca acesso público direto ao objeto (RDN §11). `ttlSeconds` default 15 min. */
    async getSignedDownloadUrl(key: string, ttlSeconds = 15 * 60): Promise<string> {
        const command = new GetObjectCommand({ Bucket: bucket(), Key: key });
        return getSignedUrl(r2Client, command, { expiresIn: ttlSeconds });
    },

    async deleteReportFile(key: string): Promise<void> {
        await r2Client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    },
};
