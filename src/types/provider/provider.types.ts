import { SSOUserCredentials } from "../user/credentials.types";
import { UserRoleType } from "../user/role.types";

export type ProviderId = "password" | "google.com" | "microsoft.com";

export type ProviderType = "google" | "microsoft" | "email&password";

export type SSOProvider = "google" | "microsoft" | "unisanta";


export interface Request_Body_SSO {
  credentials: SSOUserCredentials;
  idToken: string;
  userRole: UserRoleType;
  ipAddress: string;
  userAgent: string;
  /** Cookie `__sessionId` do mesmo navegador: o novo login substitui a sessão anterior. */
  previousSessionId?: unknown;
}
