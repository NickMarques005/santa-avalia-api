import { Request, Response, NextFunction } from "express";
import { RateLimiterRes } from "rate-limiter-flexible";
import { getRateLimiter } from "@resources/rateLimiter/rateLimiter.config";
import { handleError } from "@utils/handlers/response/responseHandler";

/**
 * Throttle dedicado pro contexto `form-screenshot` — captura "automática"
 * do client, nunca deveria vir em rajada de um usuário legítimo (RDN
 * Segurança Form Builder, P0.2). O `apiRateLimitMiddleware` genérico (60
 * escritas/min) já cobre flood geral de `storage/upload`; este middleware
 * fecha o buraco específico de "recriar o mesmo screenshot em loop".
 *
 * Chave por `formId` quando o client manda (campo opcional no body do
 * upload); sem `formId`, cai pro usuário inteiro — mais abrangente, mas
 * ainda fecha o buraco de script em loop.
 */
export const formScreenshotThrottleMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const { context, formId } = req.body as { context?: string; formId?: string };

  if (context !== "form-screenshot") {
    next();
    return;
  }

  const uid = req.user!.uid;
  const key = `user:${uid}:form:${formId ?? "unscoped"}`;

  try {
    const limiter = getRateLimiter("formScreenshotUpload");
    await limiter.consume(key);
    next();
  } catch (rejection) {
    if (rejection instanceof RateLimiterRes) {
      const retryAfter = Math.max(1, Math.ceil(rejection.msBeforeNext / 1000));
      console.warn(
        `(rate-limit) form-screenshot throttle: uid=${uid} formId=${formId ?? "unscoped"} retryAfter=${retryAfter}s`,
      );
      res.setHeader("Retry-After", String(retryAfter));
      handleError({
        res,
        status: 429,
        error: `Muitas tentativas. Tente novamente em ${retryAfter} segundo${retryAfter === 1 ? "" : "s"}.`,
        code: "TOO_MANY_REQUESTS",
        data: { retryAfter },
      });
      return;
    }

    // Falha técnica (ex: Redis indisponível) não deve derrubar a aplicação.
    console.error("Erro no throttle de form-screenshot:", rejection);
    next();
  }
};
