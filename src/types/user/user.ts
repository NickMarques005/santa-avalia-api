import { ProviderType } from "../provider/ProviderTypes";
import { UserRoleType } from "./role";

declare module "express-serve-static-core" {
    interface Request {
        user?: {
            uid: string;
            email?: string;
            role?: UserRoleType;
        };
    }
}

export interface UserData {
    uid: string;
    name: string;
    email: string;
    role: UserRoleType;
    isEmailVerified?: boolean;
    provider?: ProviderType;
    avatar?: string;
    createdAt?: Date;
    updatedAt?: Date;
}