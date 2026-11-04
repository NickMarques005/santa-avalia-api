import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  assertEditable: vi.fn(),
  assertCanViewEvaluation: vi.fn(),
  formFindById: vi.fn(),
  evaluationUpdateOne: vi.fn(),
  findEvaluationById: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  getSignedUrl: vi.fn(),
  scanBuffer: vi.fn(),
}));

vi.mock("./evaluation.service", () => ({
  assertEditable: mocks.assertEditable,
  assertCanViewEvaluation: mocks.assertCanViewEvaluation,
}));
vi.mock("@domains/forms/models/form.model", () => ({
  FormModel: { findById: () => ({ select: () => ({ lean: () => mocks.formFindById() }) }) },
}));
vi.mock("../models/evaluation.model", () => ({ EvaluationModel: { updateOne: mocks.evaluationUpdateOne } }));
vi.mock("../repositories/evaluations.repository", () => ({ EvaluationsRepository: { findEvaluationById: mocks.findEvaluationById } }));
vi.mock("@resources/storage/services/attachmentStorage.service", () => ({
  attachmentStorageService: { upload: mocks.upload, delete: mocks.remove, getSignedUrl: mocks.getSignedUrl },
}));
vi.mock("@resources/storage/services/fileScanner.service", () => ({ fileScannerService: { scanBuffer: mocks.scanBuffer } }));

import {
  deleteEvaluationAttachmentService,
  getEvaluationAttachmentUrlService,
  uploadEvaluationAttachmentService,
} from "./evaluationAttachment.service";

const PDF = Buffer.from("%PDF-1.7\nconteudo");
const file = (over: Partial<{ buffer: Buffer; mimetype: string; originalname: string }> = {}) => ({
  buffer: PDF,
  mimetype: "application/pdf",
  originalname: "trabalho.pdf",
  size: PDF.length,
  ...over,
});
const formWith = (fileConfig: Record<string, unknown> = { maxFiles: 2, allowedTypes: ["image/*", "application/pdf"], maxSizeMB: 5 }) => ({
  sections: [{ content: [{ type: "question", id: "q1", questionType: "file_upload", fileConfig }] }],
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.assertEditable.mockResolvedValue({ found: { formId: "f1", attachments: [] } });
  mocks.formFindById.mockResolvedValue(formWith());
  mocks.scanBuffer.mockResolvedValue({ status: "clean" });
  mocks.evaluationUpdateOne.mockResolvedValue({});
  mocks.upload.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
});

describe("uploadEvaluationAttachmentService", () => {
  it("fluxo feliz: valida, escaneia, grava no storage privado e registra", async () => {
    const result = await uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file() });
    expect(mocks.scanBuffer).toHaveBeenCalledWith(PDF);
    expect(mocks.upload).toHaveBeenCalledOnce();
    const [key, , mime] = mocks.upload.mock.calls[0];
    expect(key).toMatch(/^santaavalia\/evaluations\/attachments\/e1\/[0-9a-f-]{36}\.pdf$/);
    expect(mime).toBe("application/pdf");
    expect(mocks.evaluationUpdateOne).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ questionId: "q1", name: "trabalho.pdf", mimeType: "application/pdf", size: PDF.length });
    expect(result).not.toHaveProperty("key");
  });

  it("questão que não é file_upload (ou não existe) ⇒ 400", async () => {
    await expect(uploadEvaluationAttachmentService("e1", "uid", { questionId: "outra", file: file() })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("tipo fora da config do autor ⇒ 400 (config só restringe)", async () => {
    mocks.formFindById.mockResolvedValue(formWith({ maxFiles: 2, allowedTypes: ["image/*"], maxSizeMB: 5 }));
    await expect(uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file() })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("config que 'permite' Word/Excel não amplia a lista fixa: .docx/.exe são recusados", async () => {
    mocks.formFindById.mockResolvedValue(formWith({ maxFiles: 2, allowedTypes: ["application/msword", "*/*"], maxSizeMB: 5 }));
    for (const mimetype of ["application/msword", "application/x-msdownload", "text/html"]) {
      await expect(
        uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file({ mimetype, originalname: "x.bin" }) }),
      ).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("conteúdo que não bate com o tipo declarado (HTML disfarçado de PDF) ⇒ 400, sem escanear nem gravar", async () => {
    await expect(
      uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file({ buffer: Buffer.from("<script>alert(1)</script>") }) }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.scanBuffer).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("arquivo acima do limite do autor ⇒ 400", async () => {
    mocks.formFindById.mockResolvedValue(formWith({ maxFiles: 2, allowedTypes: ["application/pdf"], maxSizeMB: 1 }));
    const big = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(1024 * 1024 + 10)]);
    await expect(uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file({ buffer: big }) })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("limite de arquivos da questão ⇒ 400", async () => {
    mocks.assertEditable.mockResolvedValue({
      found: { formId: "f1", attachments: [{ id: "a", questionId: "q1" }, { id: "b", questionId: "q1" }] },
    });
    await expect(uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file() })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("antivírus acusa ⇒ 422 e nada é gravado", async () => {
    mocks.scanBuffer.mockResolvedValue({ status: "infected", signature: "Eicar-Test-Signature" });
    await expect(uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file() })).rejects.toMatchObject({
      statusCode: 422,
      code: "FILE_INFECTED",
    });
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("scanner ligado e fora do ar ⇒ propaga o 503 e nada é gravado", async () => {
    mocks.scanBuffer.mockRejectedValue(Object.assign(new Error("fora"), { statusCode: 503 }));
    await expect(uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file() })).rejects.toMatchObject({ statusCode: 503 });
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it("falha ao registrar no banco ⇒ apaga o objeto recém-gravado (sem órfão)", async () => {
    mocks.evaluationUpdateOne.mockRejectedValue(new Error("mongo caiu"));
    await expect(uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file() })).rejects.toThrow("mongo caiu");
    expect(mocks.remove).toHaveBeenCalledWith(mocks.upload.mock.calls[0][0]);
  });

  it("quem não pode editar a avaliação não chega ao upload", async () => {
    mocks.assertEditable.mockRejectedValue(Object.assign(new Error("não é você"), { statusCode: 403 }));
    await expect(uploadEvaluationAttachmentService("e1", "uid", { questionId: "q1", file: file() })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});

describe("deleteEvaluationAttachmentService", () => {
  it("tira do registro e da resposta e apaga o objeto", async () => {
    mocks.assertEditable.mockResolvedValue({ found: { attachments: [{ id: "a", questionId: "q1", mimeType: "application/pdf" }] } });
    await deleteEvaluationAttachmentService("e1", "uid", "a");
    const [, update, options] = mocks.evaluationUpdateOne.mock.calls[0];
    expect(update).toEqual({ $pull: { attachments: { id: "a" }, "answers.$[a].answer": "a" } });
    expect(options).toEqual({ arrayFilters: [{ "a.questionId": "q1" }] });
    expect(mocks.remove).toHaveBeenCalledWith("santaavalia/evaluations/attachments/e1/a.pdf");
  });

  it("id que não é desta avaliação ⇒ 404 (não apaga nada)", async () => {
    mocks.assertEditable.mockResolvedValue({ found: { attachments: [{ id: "a", questionId: "q1", mimeType: "application/pdf" }] } });
    await expect(deleteEvaluationAttachmentService("e1", "uid", "de-outra")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});

describe("getEvaluationAttachmentUrlService", () => {
  const evaluation = { attachments: [
    { id: "img", questionId: "q1", name: "foto.png", mimeType: "image/png" },
    { id: "pdf", questionId: "q1", name: "doc.pdf", mimeType: "application/pdf" },
  ] };
  beforeEach(() => {
    mocks.findEvaluationById.mockResolvedValue(evaluation);
    mocks.assertCanViewEvaluation.mockResolvedValue({ isSelf: true });
    mocks.getSignedUrl.mockResolvedValue("https://signed.example/x");
  });

  it("imagem pode abrir inline; PDF sempre baixa, mesmo pedindo inline", async () => {
    await expect(getEvaluationAttachmentUrlService("e1", "uid", "img", true)).resolves.toMatchObject({ inline: true });
    await expect(getEvaluationAttachmentUrlService("e1", "uid", "pdf", true)).resolves.toMatchObject({ inline: false });
    expect(mocks.getSignedUrl.mock.calls[1][1]).toMatchObject({ inline: false, mimeType: "application/pdf" });
  });

  it("sem permissão na avaliação ⇒ nem consulta o storage", async () => {
    mocks.assertCanViewEvaluation.mockRejectedValue(Object.assign(new Error("sem permissão"), { statusCode: 403 }));
    await expect(getEvaluationAttachmentUrlService("e1", "uid", "img", false)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.getSignedUrl).not.toHaveBeenCalled();
  });

  it("anexo inexistente ⇒ 404", async () => {
    await expect(getEvaluationAttachmentUrlService("e1", "uid", "nope", false)).rejects.toMatchObject({ statusCode: 404 });
  });
});
