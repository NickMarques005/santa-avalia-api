import { SSOUserCredentials } from "../user/credentials.types";
import { UserRoleType } from "../user/role.types";

export type ProviderType = "password" | "google.com" | "microsoft.com";

export interface Request_Body_SSO {
  credentials: SSOUserCredentials;
  idToken: string;
  userRole: UserRoleType;
  ipAddress: string;
  userAgent: string;
}
