import { ProviderType } from "../provider/ProviderTypes";
import { UserRoleType } from "../user/role";

export interface IUser extends Document {
    uid: string;
    name: string;
    email: string;
    role: UserRoleType;
    isEmailVerified: boolean;
    provider: ProviderType;
    avatar: string;
    createdAt: Date;
    updatedAt: Date;
}