import { describe, expect, it, vi } from "vitest";

vi.mock("@resources/storage/config/r2Client.config", () => ({ r2Client: {} }));
vi.mock("@resources/storage/services/objectStorage.service", () => ({ objectStorageService: {} }));
vi.mock("@domains/assets/models/asset.model", () => ({ AssetModel: {} }));

import { adminStorageService } from "./adminStorage.service";

describe("adminStorageService — chaves seguras", () => {
    it.each([
        ["fora do namespace do app", ["outra-pasta/arquivo.png"]],
        ["com path traversal", ["santaavalia/../segredo.png"]],
        ["com barras duplas", ["santaavalia//x.png"]],
    ])("recusa apagar chave %s", async (_label, keys) => {
        await expect(adminStorageService.deleteFiles(keys)).rejects.toMatchObject({ statusCode: 400 });
    });

    it("recusa lista vazia e lista grande demais", async () => {
        await expect(adminStorageService.deleteFiles([])).rejects.toMatchObject({ statusCode: 400 });
        const many = Array.from({ length: 201 }, (_, i) => `santaavalia/x/${i}.png`);
        await expect(adminStorageService.deleteFiles(many)).rejects.toMatchObject({ statusCode: 400 });
    });

    it("URL assinada também valida a chave", async () => {
        await expect(adminStorageService.getSignedUrl("../etc/passwd")).rejects.toMatchObject({ statusCode: 400 });
    });
});
