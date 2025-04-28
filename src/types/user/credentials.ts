import { ProviderType } from "../provider/ProviderTypes";
import { UserRoleType } from "./role";

export interface UserCredentials {
    name: string;
    email: string;
    password: string;
    role: UserRoleType;
}

export interface SSOUserCredentials {
    email: string;
    name: string;
    uid: string;
    provider: ProviderType;
    role: UserRoleType;
}