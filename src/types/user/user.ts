import { UserRoleType } from "./role";

export interface UserTemplate {
    uid: string;
    name: string;
    email: string;
    avatar?: string;
    role: UserRoleType;
}