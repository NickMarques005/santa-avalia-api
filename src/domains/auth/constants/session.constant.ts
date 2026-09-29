import type { CookieOptions } from "express";
import { ENV } from "@config/environment";

export const COOKIE_DOMAIN = ENV.IS_PRODUCTION ? ".santa-avalia.com" : ".santa-avalia.test";

export const BASE_COOKIE_OPTIONS: CookieOptions = {
  httpOnly: true,
  secure: true,
  path: "/",
  sameSite: "none", // para permitir uso entre domínios
  domain: COOKIE_DOMAIN,
};