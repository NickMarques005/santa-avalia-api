import { SSOUserCredentials } from "../user/credentials";
import { UserRoleType } from "../user/role";

export type ProviderType = "password" | "google.com" | "microsoft.com";

export interface Request_Body_SSO{
    credentials: SSOUserCredentials;
    idToken: string;
    userRole: UserRoleType;
}