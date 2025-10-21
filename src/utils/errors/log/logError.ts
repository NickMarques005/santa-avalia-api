import { Request } from "express";
import { HttpError } from "../base/httpError";
import chalk from "chalk";

export const logError = (err: unknown, req?: Request) => {
  const timestamp = new Date().toISOString();
  const path = req?.path || "caminho desconhecido";
  const method = req?.method || "Método desconhecido";

  if (err instanceof HttpError || err instanceof Error) {
    const firstStackLine = err.stack?.split("\n")[1]?.trim();

    console.error(
      `${chalk.gray(`[${timestamp}]`)} ${chalk.magenta(
        method
      )} ${chalk.cyan(path)} | ${chalk.red(err.name)}: ${chalk.white(
        err.message
      )} ${
        firstStackLine
          ? `\n${chalk.yellow("→")} ${chalk.yellow(firstStackLine)}`
          : ""
      }`
    );
  } else {
    console.error(
      `${chalk.gray(`[${timestamp}]`)} ${chalk.magenta(method)} ${chalk.cyan(
        path
      )} | ${chalk.red("Erro desconhecido")}`,
      err
    );
  }
};