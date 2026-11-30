import type { CookieOptions } from "express";

// Domínio pai compartilhado por app, auth e API (ex.: ".meudominio.com"); padrão = domínio local de teste.
export const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || ".santa-avalia.test";

export const BASE_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  path: "/",
  sameSite: "none", // para permitir uso entre domínios
  domain: COOKIE_DOMAIN,
};