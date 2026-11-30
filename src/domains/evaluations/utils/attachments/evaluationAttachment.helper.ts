import { IEvaluationAttachment, IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { matchesDeclaredImageType } from "@domains/storage/helpers/verifyImageSignature.helper";

/**
 * Anexos de respostas (`file_upload`) são arquivos de TERCEIROS: a lista de tipos é fixa no servidor e a configuração
 * do autor do formulário (`fileConfig.allowedTypes`) só pode restringi-la, nunca ampliá-la.
 */
export const ATTACHMENT_MIME_TYPES: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "application/pdf": "pdf",
};

export const IMAGE_ATTACHMENT_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_QUESTION = 10;
export const MAX_ATTACHMENTS_PER_EVALUATION = 30;
const MAX_NAME_LENGTH = 120;

/** `image/*` (o valor do builder) expande para as imagens aceitas; qualquer tipo fora da lista fixa é ignorado. */
export const resolveAllowedAttachmentTypes = (declared: readonly string[] | undefined): string[] => {
    const requested = declared && declared.length > 0 ? declared : ["image/*", "application/pdf"];
    const allowed = new Set<string>();
    for (const type of requested) {
        if (type === "image/*") IMAGE_ATTACHMENT_MIME_TYPES.forEach((mime) => allowed.add(mime));
        else if (type in ATTACHMENT_MIME_TYPES) allowed.add(type);
    }
    return [...allowed];
};

/** Teto efetivo por arquivo: o do autor (MB) limitado ao do servidor. */
export const resolveAttachmentMaxBytes = (maxSizeMB: unknown): number =>
    typeof maxSizeMB === "number" && maxSizeMB > 0
        ? Math.min(Math.floor(maxSizeMB * 1024 * 1024), MAX_ATTACHMENT_BYTES)
        : MAX_ATTACHMENT_BYTES;

export const resolveAttachmentMaxFiles = (maxFiles: unknown): number =>
    typeof maxFiles === "number" && maxFiles >= 1 ? Math.min(Math.floor(maxFiles), MAX_FILES_PER_QUESTION) : 1;

/**
 * Nome só para exibir/baixar: o multer entrega o `originalname` decodificado como latin1, então reinterpreta como
 * UTF-8; tira caminho, controles e aspas e limita o tamanho. Nunca entra em chave de storage.
 */
export const sanitizeAttachmentName = (raw: string): string => {
    let name = Buffer.from(raw ?? "", "latin1").toString("utf8");
    if (name.includes("�")) name = raw;
    name = name
        .replace(/[\\/]+/g, " ")
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f"<>:|?*]+/g, " ")
        .replace(/\s+/g, " ")
        .replace(/^[\s.]+/, "")
        .trim();
    if (name.length > MAX_NAME_LENGTH) {
        const dot = name.lastIndexOf(".");
        const ext = dot > 0 && name.length - dot <= 8 ? name.slice(dot) : "";
        name = `${name.slice(0, MAX_NAME_LENGTH - ext.length)}${ext}`;
    }
    return name || "arquivo";
};

/** Magic bytes reais contra o tipo declarado — nunca confiar em `Content-Type`/extensão. */
export const matchesAttachmentSignature = (buffer: Buffer, mimeType: string): boolean => {
    if (mimeType === "application/pdf") return buffer.length >= 5 && buffer.subarray(0, 5).toString("latin1") === "%PDF-";
    return matchesDeclaredImageType(buffer, mimeType);
};

/** Só imagem pode ser exibida na tela (`inline`); PDF e o resto sempre baixam como anexo. */
export const isInlineSafeAttachment = (mimeType: string): boolean => IMAGE_ATTACHMENT_MIME_TYPES.includes(mimeType);

/** Chave no storage PRIVADO — derivada, sem nada vindo do cliente. */
export const evaluationAttachmentKey = (evaluationId: string, attachment: Pick<IEvaluationAttachment, "id" | "mimeType">): string =>
    `${evaluationAttachmentsPrefix(evaluationId)}${attachment.id}.${ATTACHMENT_MIME_TYPES[attachment.mimeType] ?? "bin"}`;

export const evaluationAttachmentsPrefix = (evaluationId: string): string => `santaavalia/evaluations/attachments/${evaluationId}/`;

/**
 * Cada id citado numa resposta `file_upload` precisa existir no registro DESTA avaliação e pertencer à mesma questão
 * (impede referenciar o arquivo de outra avaliação/questão). Devolve as questões com referência inválida.
 */
export const findInvalidAttachmentRefs = (
    answers: Pick<IEvaluationAnswer, "questionId" | "questionType" | "answer">[],
    attachments: Pick<IEvaluationAttachment, "id" | "questionId">[],
): string[] => {
    const owner = new Map(attachments.map((item) => [item.id, item.questionId]));
    const invalid: string[] = [];
    for (const item of answers) {
        if (item.questionType !== "file_upload" || !Array.isArray(item.answer)) continue;
        if (item.answer.some((id) => typeof id !== "string" || owner.get(id) !== item.questionId)) invalid.push(item.questionId);
    }
    return invalid;
};

/** Anexos do registro que nenhuma resposta cita — órfãos a apagar no envio. */
export const findUnreferencedAttachments = <T extends Pick<IEvaluationAttachment, "id">>(
    answers: Pick<IEvaluationAnswer, "questionType" | "answer">[],
    attachments: T[],
): T[] => {
    const referenced = new Set<string>();
    for (const item of answers) {
        if (item.questionType === "file_upload" && Array.isArray(item.answer)) item.answer.forEach((id) => referenced.add(String(id)));
    }
    return attachments.filter((item) => !referenced.has(item.id));
};
