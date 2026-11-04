import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Error as MongooseError } from "mongoose";

vi.mock("@utils/errors/log/logError", () => ({ logError: vi.fn() }));
vi.mock("@domains/logs/services/appLog.service", () => ({ recordErrorLog: vi.fn(), recordLog: vi.fn() }));

import { errorManagementMiddleware } from "./errorManagement.middleware";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";

const run = (err: unknown) => {
  const body: { status?: number; json?: Record<string, unknown> } = {};
  const res = {
    status(code: number) {
      body.status = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      body.json = payload;
      return this;
    },
  };
  errorManagementMiddleware(err, {} as never, res as never, vi.fn());
  return body;
};

describe("errorManagementMiddleware — erros HTTP", () => {
  it("devolve o código e os `details` do erro em `data` (o cliente reage ao código com o contexto)", () => {
    const out = run(new BadRequestError("A nota final deve estar entre 0 e 100.", "FINAL_GRADE_OUT_OF_RANGE", { maxScore: 100 }));
    expect(out.status).toBe(400);
    expect(out.json).toMatchObject({ success: false, code: "FINAL_GRADE_OUT_OF_RANGE", data: { maxScore: 100 } });
    expect(String(out.json?.error)).toContain("A nota final deve estar entre 0 e 100.");
  });

  it("409 com código e detalhes", () => {
    const out = run(new ConflictError("Avaliação já enviada.", "EVALUATION_NOT_EDITABLE", { status: "completed" }));
    expect(out.status).toBe(409);
    expect(out.json).toMatchObject({ code: "EVALUATION_NOT_EDITABLE", data: { status: "completed" } });
  });

  it("sem `details` não inventa `data` (respostas existentes não mudam)", () => {
    const out = run(new NotFoundError("Avaliação não encontrada."));
    expect(out.status).toBe(404);
    expect(out.json).not.toHaveProperty("data");
    expect(out.json).not.toHaveProperty("code");
  });
});

describe("errorManagementMiddleware — nunca expõe texto técnico", () => {
  const ORIGINAL_ENV = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = ORIGINAL_ENV;
  });

  // Regressão: antes só `NODE_ENV === "production"` escondia `err.message`; fora dele o TypeError ia ao usuário.
  it.each(["development", "test", "production", undefined])("erro desconhecido vira 500 genérico (NODE_ENV=%s)", (env) => {
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;

    const out = run(new TypeError("Cannot destructure property 'currentSessionId' of 'req.body' as it is undefined."));

    expect(out.status).toBe(500);
    expect(String(out.json?.error)).toContain("Houve um erro interno no servidor.");
    expect(JSON.stringify(out.json)).not.toMatch(/destructure|currentSessionId|req\.body/);
  });

  it("throw de valor que não é Error (string/objeto) também é genérico", () => {
    expect(JSON.stringify(run("segredo: senha do banco").json)).not.toContain("senha do banco");
    expect(JSON.stringify(run({ message: "stack interna", statusCode: 404 }).json)).not.toContain("stack interna");
  });

  it("ZodError → 400 com mensagem fixa; o detalhe por campo vai em data.fields", () => {
    const parsed = z.object({ title: z.string().min(1) }).safeParse({});
    const out = run(parsed.error);

    expect(out.status).toBe(400);
    expect(out.json).toMatchObject({ code: "VALIDATION_ERROR", data: { fields: [{ field: "title" }] } });
    expect(String(out.json?.error)).not.toMatch(/expected|received|Invalid input/);
  });

  it("JSON malformado do body-parser → 400 em português (não 500 nem a mensagem do parser)", () => {
    const err = Object.assign(new SyntaxError("Unexpected token } in JSON at position 12"), {
      statusCode: 400,
      type: "entity.parse.failed",
    });

    const out = run(err);

    expect(out.status).toBe(400);
    expect(String(out.json?.error)).toContain("O corpo da requisição não é um JSON válido.");
    expect(JSON.stringify(out.json)).not.toContain("Unexpected token");
  });

  it("corpo grande demais → 413", () => {
    const out = run(Object.assign(new Error("request entity too large"), { statusCode: 413, type: "entity.too.large" }));
    expect(out.status).toBe(413);
  });

  it("CastError do Mongoose → 400 sem a mensagem do driver", () => {
    const out = run(new MongooseError.CastError("ObjectId", "undefined", "_id"));

    expect(out.status).toBe(400);
    expect(String(out.json?.error)).toContain("Identificador inválido.");
    expect(JSON.stringify(out.json)).not.toContain("Cast to");
  });

  it("ValidationError do Mongoose → 400 sem detalhes do schema", () => {
    const err = new MongooseError.ValidationError();
    err.addError("status", new MongooseError.ValidatorError({ message: "`xpto` is not a valid enum value for path `status`." }));

    const out = run(err);

    expect(out.status).toBe(400);
    expect(JSON.stringify(out.json)).not.toMatch(/enum|path `status`/);
  });

  it("violação de unique não tratada → 409 sem expor índice/valor", () => {
    const out = run(Object.assign(new Error("E11000 duplicate key error collection: db.users index: email_1 dup key"), { code: 11000 }));

    expect(out.status).toBe(409);
    expect(JSON.stringify(out.json)).not.toMatch(/E11000|email_1|collection/);
  });
});
