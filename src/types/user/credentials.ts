import { UserRoleType } from "./role";

export interface UserCredentials {
    name: string;
    email: string;
    password: string;
    role: UserRoleType;
}