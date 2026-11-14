import { randomUUID } from "crypto";
import { BadRequestError, NotFoundError, UnprocessableEntityError } from "@utils/errors";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { FormModel } from "@domains/forms/models/form.model";
import { attachmentStorageService } from "@resources/storage/services/attachmentStorage.service";
import { fileScannerService } from "@resources/storage/services/fileScanner.service";
import { EvaluationModel } from "../models/evaluation.model";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import { assertCanViewEvaluation, assertEditable } from "./evaluation.service";
import { EvaluationAttachment } from "@app-types/features/evaluation/evaluation.types";
import { IEvaluationAttachment } from "@app-types/models/evaluation.model.types";
import {
    MAX_ATTACHMENTS_PER_EVALUATION,
    evaluationAttachmentKey,
    isInlineSafeAttachment,
    matchesAttachmentSignature,
    resolveAllowedAttachmentTypes,
    resolveAttachmentMaxBytes,
    resolveAttachmentMaxFiles,
    sanitizeAttachmentName,
} from "../utils/attachments/evaluationAttachment.helper";

const toView = (attachment: IEvaluationAttachment): EvaluationAttachment =>
    formatEntityId(attachment, { removeV: true, dateToIso: true, deep: true }) as EvaluationAttachment;

/** Questão `file_upload` do formulário da avaliação (config vinda do autor — só restringe, nunca amplia). */
const findFileUploadQuestion = (sections: { content?: unknown[] }[], questionId: string) => {
    for (const section of sections ?? []) {
        for (const item of (section.content ?? []) as { id?: string; type?: string; questionType?: string; fileConfig?: Record<string, unknown> }[]) {
            if (item.type === "question" && item.id === questionId && item.questionType === "file_upload") return item;
        }
    }
    return null;
};

export interface UploadAttachmentInput {
    questionId: string;
    file: { buffer: Buffer; mimetype: string; originalname: string; size: number };
}

export const uploadEvaluationAttachmentService = async (
    evaluationId: string,
    requesterUid: string,
    input: UploadAttachmentInput,
): Promise<EvaluationAttachment> => {
    // Na revisão (apresentação), anexo novo pode entrar: só vale se o novo envio o referenciar (o resto é podado).
    const { found } = await assertEditable(evaluationId, requesterUid, { revision: true });

    const form = await FormModel.findById(found.formId).select("sections").lean();
    const question = form ? findFileUploadQuestion(form.sections as { content?: unknown[] }[], input.questionId) : null;
    if (!question) throw new BadRequestError("Questão de envio de arquivo não encontrada neste formulário.");

    const { buffer, mimetype } = input.file;
    const fileConfig = question.fileConfig ?? {};

    if (!resolveAllowedAttachmentTypes(fileConfig.allowedTypes as string[] | undefined).includes(mimetype)) {
        throw new BadRequestError("Tipo de arquivo não permitido nesta questão.");
    }
    const maxBytes = resolveAttachmentMaxBytes(fileConfig.maxSizeMB);
    if (buffer.length === 0 || buffer.length > maxBytes) {
        throw new BadRequestError(`O arquivo deve ter no máximo ${Math.round((maxBytes / 1024 / 1024) * 10) / 10} MB.`);
    }
    if (!matchesAttachmentSignature(buffer, mimetype)) {
        throw new BadRequestError("O conteúdo do arquivo não corresponde ao tipo informado.");
    }

    const current = found.attachments ?? [];
    if (current.length >= MAX_ATTACHMENTS_PER_EVALUATION) {
        throw new BadRequestError("Limite de arquivos desta avaliação atingido.");
    }
    if (current.filter((item) => item.questionId === input.questionId).length >= resolveAttachmentMaxFiles(fileConfig.maxFiles)) {
        throw new BadRequestError("Limite de arquivos desta questão atingido. Remova um para enviar outro.");
    }

    const scan = await fileScannerService.scanBuffer(buffer);
    if (scan.status === "infected") {
        console.warn(`(attachments) Arquivo bloqueado pelo antivírus — avaliação ${evaluationId}, assinatura "${scan.signature}"`);
        throw new UnprocessableEntityError("O arquivo foi bloqueado pela verificação de segurança.", "FILE_INFECTED");
    }

    const attachment: IEvaluationAttachment = {
        id: randomUUID(),
        questionId: input.questionId,
        name: sanitizeAttachmentName(input.file.originalname),
        size: buffer.length,
        mimeType: mimetype,
        uploadedAt: new Date(),
    };
    const key = evaluationAttachmentKey(evaluationId, attachment);

    await attachmentStorageService.upload(key, buffer, mimetype);
    try {
        await EvaluationModel.updateOne({ _id: evaluationId }, { $push: { attachments: attachment } });
    } catch (err) {
        await attachmentStorageService.delete(key).catch(() => undefined);
        throw err;
    }
    return toView(attachment);
};

export const deleteEvaluationAttachmentService = async (evaluationId: string, requesterUid: string, attachmentId: string): Promise<void> => {
    const { found } = await assertEditable(evaluationId, requesterUid);
    const attachment = (found.attachments ?? []).find((item) => item.id === attachmentId);
    if (!attachment) throw new NotFoundError("Arquivo não encontrado.");

    // Tira do registro e da resposta no mesmo update: nenhuma resposta fica apontando para um arquivo que sumiu.
    await EvaluationModel.updateOne(
        { _id: evaluationId },
        { $pull: { attachments: { id: attachmentId }, "answers.$[a].answer": attachmentId } },
        { arrayFilters: [{ "a.questionId": attachment.questionId }] },
    );
    await attachmentStorageService.delete(evaluationAttachmentKey(evaluationId, attachment)).catch((err) => {
        console.error("(attachments) Falha ao apagar arquivo do storage:", err);
    });
};

/** URL assinada de 60 s para o dono da avaliação ou quem gerencia as avaliações do evento. Só imagem pode ser `inline`. */
export const getEvaluationAttachmentUrlService = async (
    evaluationId: string,
    requesterUid: string,
    attachmentId: string,
    wantsInline: boolean,
): Promise<{ url: string; name: string; mimeType: string; inline: boolean }> => {
    const found = await EvaluationsRepository.findEvaluationById(evaluationId);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");
    await assertCanViewEvaluation(found, requesterUid);

    const attachment = (found.attachments ?? []).find((item) => item.id === attachmentId);
    if (!attachment) throw new NotFoundError("Arquivo não encontrado.");

    const inline = wantsInline && isInlineSafeAttachment(attachment.mimeType);
    const url = await attachmentStorageService.getSignedUrl(evaluationAttachmentKey(evaluationId, attachment), {
        mimeType: attachment.mimeType,
        fileName: attachment.name,
        inline,
    });
    return { url, name: attachment.name, mimeType: attachment.mimeType, inline };
};
