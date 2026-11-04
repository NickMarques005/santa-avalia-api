import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("../models/appLog.model", () => ({
    AppLogModel: { create: (...args: unknown[]) => create(...args) },
    APP_LOG_RETENTION_DAYS: 30,
}));

import { recordErrorLog, recordLog } from "./appLog.service";

beforeEach(() => {
    create.mockReset();
    create.mockResolvedValue({});
});

describe("recordLog", () => {
    it("grava o registro e trunca mensagens longas", () => {
        recordLog({ level: "info", category: "admin", action: "t.long", message: "x".repeat(900) });
        expect(create).toHaveBeenCalledTimes(1);
        expect(create.mock.calls[0][0].message.length).toBeLessThanOrEqual(501);
    });

    it("rajada do mesmo erro vira um registro só (e o próximo informa quantos foram suprimidos)", () => {
        const input = { level: "error" as const, category: "http" as const, action: "t.flood", message: "mesmo erro" };
        recordLog(input);
        recordLog(input);
        recordLog(input);
        expect(create).toHaveBeenCalledTimes(1);
    });

    it("mensagens diferentes não se suprimem", () => {
        recordLog({ level: "warn", category: "job", action: "t.diff", message: "a" });
        recordLog({ level: "warn", category: "job", action: "t.diff", message: "b" });
        expect(create).toHaveBeenCalledTimes(2);
    });

    it("falha ao gravar nunca lança", async () => {
        create.mockRejectedValue(new Error("banco fora"));
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        expect(() => recordLog({ level: "error", category: "system", action: "t.fail", message: "x" })).not.toThrow();
        await Promise.resolve();
        spy.mockRestore();
    });
});

describe("recordErrorLog", () => {
    it("usa nome e mensagem do erro e guarda a stack em details", () => {
        recordErrorLog(new TypeError("boom"), { category: "http", action: "t.err" });
        const saved = create.mock.calls[0][0];
        expect(saved).toMatchObject({ level: "error", message: "TypeError: boom" });
        expect(saved.details.stack).toContain("TypeError");
    });
});
