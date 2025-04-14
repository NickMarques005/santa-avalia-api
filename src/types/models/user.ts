import { UserRoleType } from "../user/role";

export interface IUser extends Document {
    name: string;
    email: string;
    role: UserRoleType;
    isEmailVerified: boolean;
    avatar: string;
    createdAt: Date;
    updatedAt: Date;
}