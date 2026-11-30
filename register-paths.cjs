// Resolve os aliases do tsconfig (@domains/*, @config/*…) para o JS compilado em dist/, sem depender de variável de ambiente.
const path = require("path");
const { loadConfig, register } = require("tsconfig-paths");

const config = loadConfig(__dirname);
if (config.resultType !== "success") throw new Error(`tsconfig não encontrado: ${config.message}`);

register({ baseUrl: path.join(__dirname, "dist"), paths: config.paths });
