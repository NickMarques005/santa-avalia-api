import { Request } from "express";
import { HttpError } from "../base/httpError";
import chalk from "chalk";

const isFirebaseError = (
  err: unknown,
): err is { errorInfo: { code: string; message: string } } =>
  typeof err === "object" &&
  err !== null &&
  "errorInfo" in err &&
  typeof (err as any).errorInfo?.code === "string";

export const logError = (err: unknown, req?: Request) => {
  const timestamp = new Date().toISOString();
  const path = req?.path ?? "—";
  const method = req?.method ?? "—";
  const prefix = `${chalk.gray(`[${timestamp}]`)} ${chalk.magenta(method)} ${chalk.cyan(path)}`;

  if (err instanceof HttpError || err instanceof Error) {
    const isDev = process.env.NODE_ENV !== "production";
    if (isDev) {
      console.error(`${prefix} | ${chalk.red(err.name)}: ${chalk.white(err.message)}`);
      if (err.stack) console.error(chalk.yellow(err.stack));
    } else {
      const firstStackLine = err.stack?.split("\n")[1]?.trim();
      console.error(
        `${prefix} | ${chalk.red(err.name)}: ${chalk.white(err.message)}${
          firstStackLine ? `\n${chalk.yellow("→")} ${chalk.yellow(firstStackLine)}` : ""
        }`
      );
    }
  } else if (isFirebaseError(err)) {
    console.error(
      `${prefix} | ${chalk.red("Firebase")} ${chalk.yellow(err.errorInfo.code)}: ${chalk.white(err.errorInfo.message)}`
    );
  } else {
    console.error(`${prefix} | ${chalk.red("Erro desconhecido")}`, err);
  }
};