import { Request } from "express";
import { PublicViewer } from "./publicVisibility.helper";

/**
 * Quem está pedindo. `req.user` só existe se `optionalAuthMiddleware` validou o cookie de sessão;
 * visitante anônimo (ou com cookie inválido/expirado, que o middleware descarta) é `authenticated: false`.
 */
export const resolvePublicViewer = (req: Request): PublicViewer => ({
  authenticated: Boolean(req.user?.uid),
  uid: req.user?.uid ?? null,
  email: req.user?.email ?? null,
  emailVerified: req.user?.email_verified === true,
});
