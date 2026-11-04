import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./log/logError", () => ({ logError: vi.fn() }));

import { logError } from "./log/logError";
import { NotFoundError } from "./types/notFoundError";
import { userSafeMessage, zodIssuesToFields } from "./safeError";

describe("userSafeMessage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("HttpError: devolve a mensagem escrita para o usuário, sem logar", () => {
    expect(userSafeMessage(new NotFoundError("Projeto não encontrado."), "Erro ao remover")).toBe("Projeto não encontrado.");
    expect(logError).not.toHaveBeenCalled();
  });

  it("qualquer outro erro: devolve o fallback e manda o original para o log", () => {
    const boom = new TypeError("Cannot read properties of undefined (reading 'id')");

    expect(userSafeMessage(boom, "Erro ao remover")).toBe("Erro ao remover");
    expect(logError).toHaveBeenCalledWith(boom);
  });

  it("valor que não é Error (string, undefined) também cai no fallback", () => {
    expect(userSafeMessage("falhou", "Erro ao remover")).toBe("Erro ao remover");
    expect(userSafeMessage(undefined, "Erro ao remover")).toBe("Erro ao remover");
  });
});

describe("zodIssuesToFields", () => {
  it("junta o caminho com '.' e usa 'root' quando vazio (aguenta symbol no path)", () => {
    expect(
      zodIssuesToFields([
        { path: ["sections", 0, "title"], message: "m1" },
        { path: [], message: "m2" },
        { path: [Symbol("x")], message: "m3" },
      ]),
    ).toEqual([
      { field: "sections.0.title", message: "m1" },
      { field: "root", message: "m2" },
      { field: "Symbol(x)", message: "m3" },
    ]);
  });
});
