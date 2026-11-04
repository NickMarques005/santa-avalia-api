import { describe, expect, it } from "vitest";
import {
  MAX_ATTACHMENT_BYTES,
  evaluationAttachmentKey,
  findInvalidAttachmentRefs,
  findUnreferencedAttachments,
  isInlineSafeAttachment,
  matchesAttachmentSignature,
  resolveAllowedAttachmentTypes,
  resolveAttachmentMaxBytes,
  resolveAttachmentMaxFiles,
  sanitizeAttachmentName,
} from "./evaluationAttachment.helper";

describe("resolveAllowedAttachmentTypes", () => {
  it("image/* expande para as imagens aceitas e PDF passa", () => {
    expect(resolveAllowedAttachmentTypes(["image/*", "application/pdf"]).sort()).toEqual(
      ["application/pdf", "image/jpeg", "image/png", "image/webp"].sort(),
    );
  });

  it("a config do autor só restringe: Word, Excel, HTML, SVG e executável nunca entram", () => {
    const types = resolveAllowedAttachmentTypes([
      "application/msword",
      "application/vnd.ms-excel",
      "text/html",
      "image/svg+xml",
      "application/x-msdownload",
      "*/*",
      "application/pdf",
    ]);
    expect(types).toEqual(["application/pdf"]);
  });

  it("sem config usa imagens + PDF; config só com tipos proibidos não aceita nada", () => {
    expect(resolveAllowedAttachmentTypes(undefined)).toContain("application/pdf");
    expect(resolveAllowedAttachmentTypes(["application/msword"])).toEqual([]);
  });
});

describe("limites", () => {
  it("tamanho: o do autor, limitado ao teto do servidor", () => {
    expect(resolveAttachmentMaxBytes(2)).toBe(2 * 1024 * 1024);
    expect(resolveAttachmentMaxBytes(100)).toBe(MAX_ATTACHMENT_BYTES);
    expect(resolveAttachmentMaxBytes(undefined)).toBe(MAX_ATTACHMENT_BYTES);
    expect(resolveAttachmentMaxBytes(0)).toBe(MAX_ATTACHMENT_BYTES);
  });

  it("quantidade: ao menos 1 e no máximo o teto", () => {
    expect(resolveAttachmentMaxFiles(3)).toBe(3);
    expect(resolveAttachmentMaxFiles(99)).toBe(10);
    expect(resolveAttachmentMaxFiles(undefined)).toBe(1);
  });
});

describe("sanitizeAttachmentName", () => {
  it("tira caminho, controles e aspas", () => {
    expect(sanitizeAttachmentName("../../etc/passwd")).toBe("etc passwd");
    expect(sanitizeAttachmentName('a"b<c>.pdf')).toBe("a b c .pdf");
    expect(sanitizeAttachmentName("..\\..\\x.png")).toBe("x.png");
    expect(sanitizeAttachmentName("..hidden.pdf")).toBe("hidden.pdf");
  });

  it("nome vazio vira 'arquivo' e nome longo é cortado preservando a extensão", () => {
    expect(sanitizeAttachmentName("///")).toBe("arquivo");
    const long = sanitizeAttachmentName(`${"a".repeat(300)}.pdf`);
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long.endsWith(".pdf")).toBe(true);
  });

  it("reinterpreta o latin1 do multer como UTF-8", () => {
    const mangled = Buffer.from("relatório.pdf", "utf8").toString("latin1");
    expect(sanitizeAttachmentName(mangled)).toBe("relatório.pdf");
    expect(sanitizeAttachmentName("relatório.pdf")).toBe("relatório.pdf");
  });
});

describe("matchesAttachmentSignature", () => {
  it("PDF exige %PDF- no início", () => {
    expect(matchesAttachmentSignature(Buffer.from("%PDF-1.7\n..."), "application/pdf")).toBe(true);
    expect(matchesAttachmentSignature(Buffer.from("<html></html>"), "application/pdf")).toBe(false);
    expect(matchesAttachmentSignature(Buffer.from("MZ\x90\x00"), "application/pdf")).toBe(false);
  });

  it("imagem confere os magic bytes e tipo desconhecido nunca passa", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect(matchesAttachmentSignature(png, "image/png")).toBe(true);
    expect(matchesAttachmentSignature(png, "image/jpeg")).toBe(false);
    expect(matchesAttachmentSignature(png, "text/html")).toBe(false);
  });
});

describe("isInlineSafeAttachment", () => {
  it("só imagem abre na tela; PDF baixa", () => {
    expect(isInlineSafeAttachment("image/png")).toBe(true);
    expect(isInlineSafeAttachment("application/pdf")).toBe(false);
    expect(isInlineSafeAttachment("text/html")).toBe(false);
  });
});

describe("evaluationAttachmentKey", () => {
  it("chave derivada, no prefixo privado da avaliação, com extensão do tipo conferido", () => {
    expect(evaluationAttachmentKey("e1", { id: "x", mimeType: "application/pdf" })).toBe("santaavalia/evaluations/attachments/e1/x.pdf");
    expect(evaluationAttachmentKey("e1", { id: "y", mimeType: "image/jpeg" })).toBe("santaavalia/evaluations/attachments/e1/y.jpg");
  });
});

describe("referências da resposta", () => {
  const attachments = [
    { id: "a1", questionId: "q1" },
    { id: "a2", questionId: "q2" },
  ];
  const upload = (questionId: string, answer: unknown) => ({ questionId, questionType: "file_upload", answer: answer as string[] });

  it("aceita ids do registro da própria questão", () => {
    expect(findInvalidAttachmentRefs([upload("q1", ["a1"])], attachments)).toEqual([]);
    expect(findInvalidAttachmentRefs([upload("q1", [])], attachments)).toEqual([]);
  });

  it("recusa id de outra questão, id inexistente e valor que não é string", () => {
    expect(findInvalidAttachmentRefs([upload("q1", ["a2"])], attachments)).toEqual(["q1"]);
    expect(findInvalidAttachmentRefs([upload("q1", ["de-outra-avaliacao"])], attachments)).toEqual(["q1"]);
    expect(findInvalidAttachmentRefs([upload("q1", [{ $ne: null }])], attachments)).toEqual(["q1"]);
  });

  it("ignora respostas de outros tipos", () => {
    expect(findInvalidAttachmentRefs([{ questionId: "q3", questionType: "short_text", answer: "a2" }], attachments)).toEqual([]);
  });

  it("órfãos: anexos que nenhuma resposta cita", () => {
    expect(findUnreferencedAttachments([upload("q1", ["a1"])], attachments).map((a) => a.id)).toEqual(["a2"]);
    expect(findUnreferencedAttachments([], attachments)).toHaveLength(2);
  });
});
