import js from "@eslint/js";
import tseslint from "typescript-eslint";

// Camadas: controller → service → repository → model. `import type` é livre (tipos não criam dependência em runtime).
// Todas as regras de camada são erro: nenhuma camada pula a de baixo.
const layer = (group, message) => ({ group, message, allowTypeImports: true });

const MODELS = ["**/models/*", "!**/models/*.types"];

export default tseslint.config(
    { ignores: ["dist/**", "node_modules/**", "coverage/**", "docs/**"] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ["*.cjs"],
        languageOptions: { sourceType: "commonjs", globals: { require: "readonly", __dirname: "readonly" } },
        rules: { "@typescript-eslint/no-require-imports": "off" },
    },
    {
        files: ["src/**/*.ts"],
        rules: {
            "no-undef": "off", // o tsc já checa
            "@typescript-eslint/no-explicit-any": "off",
            "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
        },
    },
    {
        files: ["src/domains/*/controllers/**/*.ts"],
        ignores: ["**/*.test.ts"],
        rules: {
            "@typescript-eslint/no-restricted-imports": ["error", {
                patterns: [
                    layer(MODELS, "Controller não fala com o banco: chame um service."),
                    layer(["**/repositories/*"], "Controller não usa repository: chame um service."),
                ],
            }],
        },
    },
    {
        files: ["src/domains/*/services/**/*.ts"],
        ignores: ["**/*.test.ts"],
        rules: {
            "@typescript-eslint/no-restricted-imports": ["error", {
                patterns: [layer(MODELS, "Service acessa dados só via repository (do próprio domínio ou do domínio dono).")],
            }],
        },
    },
    {
        files: ["src/domains/*/repositories/**/*.ts"],
        ignores: ["**/*.test.ts"],
        rules: {
            "@typescript-eslint/no-restricted-imports": ["error", {
                // serviços de infraestrutura (@resources: storage, filas) são permitidos
                patterns: [layer(["@domains/**/services/*", "../services/*", "../../*/services/*"], "Repository não chama service (camada invertida).")],
            }],
        },
    },
);
