import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { r2Client } from "../config/r2Client.config";
import { ReportType, ReportFormatType } from "@app-types/models/report.model.types";

const CONTENT_TYPE_BY_FORMAT: Record<ReportFormatType, string> = {
    pdf: "application/pdf",
    csv: "text/csv",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Raiz dos relatórios no bucket: `santaavalia/reports/<tipo>/…`, alinhada ao namespace `santaavalia/` dos demais assets. */
const REPORTS_ROOT = "santaavalia/reports";

const bucket = () => process.env.R2_BUCKET_NAME!;

const buildPreviewKey = (key: string) => `${key}.preview.json`;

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
    filters: { eventId?: string | null; presentationId?: string | null; projectId?: string | null; evaluationId?: string | null },
): string => {
    if (type === "evaluation" && filters.evaluationId) {
        return `${REPORTS_ROOT}/evaluations/${filters.evaluationId}/${reportId}-${type}.${format}`;
    }
    if (type === "project" && filters.projectId) {
        return `${REPORTS_ROOT}/projects/${filters.projectId}/${reportId}-${type}.${format}`;
    }
    if (filters.presentationId) {
        return `${REPORTS_ROOT}/presentations/${filters.presentationId}/${reportId}-${type}.${format}`;
    }
    // event | comparative
    return `${REPORTS_ROOT}/events/${filters.eventId}/${reportId}-${type}.${format}`;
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
    async getSignedDownloadUrl(key: string, ttlSeconds = 15 * 60, fileName?: string): Promise<string> {
        // `fileName` (ASCII, de `buildReportDownloadName`) dá ao arquivo baixado o título do relatório, não o id do objeto.
        const command = new GetObjectCommand({
            Bucket: bucket(),
            Key: key,
            ...(fileName ? { ResponseContentDisposition: `attachment; filename="${fileName}"` } : {}),
        });
        return getSignedUrl(r2Client, command, { expiresIn: ttlSeconds });
    },

    /**
     * Conteúdo (`ReportContent`) que originou o arquivo, guardado ao lado dele para a prévia da tela de detalhe mostrar
     * exatamente o que foi renderizado — sem recalcular (os dados do evento podem ter mudado depois da geração).
     */
    async uploadReportPreview(key: string, content: unknown): Promise<void> {
        await r2Client.send(
            new PutObjectCommand({
                Bucket: bucket(),
                Key: buildPreviewKey(key),
                Body: JSON.stringify(content),
                ContentType: "application/json",
            }),
        );
    },

    /** `null` quando não existe (relatórios gerados antes da prévia) — nunca lança por ausência. */
    async getReportPreview<T>(key: string): Promise<T | null> {
        try {
            const result = await r2Client.send(new GetObjectCommand({ Bucket: bucket(), Key: buildPreviewKey(key) }));
            const body = await result.Body?.transformToString();
            return body ? (JSON.parse(body) as T) : null;
        } catch (err) {
            if ((err as { name?: string }).name === "NoSuchKey") return null;
            throw err;
        }
    },

    async deleteReportFile(key: string): Promise<void> {
        await r2Client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
        // Apagar objeto inexistente não é erro no R2 — relatórios sem prévia passam direto.
        await r2Client.send(new DeleteObjectCommand({ Bucket: bucket(), Key: buildPreviewKey(key) }));
    },
};
