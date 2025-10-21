import { UserRoleType } from "./role.types";

export interface UserCredentials {
    name: string;
    email: string;
    username: string;
    password: string;
    role: UserRoleType;
}

export interface SSOUserCredentials {
    email: string;
    name: string;
    uid: string;
    avatar?: string;
}