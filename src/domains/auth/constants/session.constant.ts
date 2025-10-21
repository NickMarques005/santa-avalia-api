import type { CookieOptions } from "express";

const isProduction = process.env.NODE_ENV === "production";

export const COOKIE_DOMAIN = isProduction ? ".santa-avalia.com" : ".santa-avalia.test";

export const BASE_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  path: "/",
  sameSite: "none", // para permitir uso entre domínios
  domain: COOKIE_DOMAIN,
};