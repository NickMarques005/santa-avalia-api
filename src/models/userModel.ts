import { Schema, model } from "mongoose";
import { IUser } from "../types/models/user";
import { UserRole } from "../enums/userRole";

const UserSchema = new Schema<IUser>(
    {
        uid: { type: String, required: true },
        name: { type: String, required: true },
        email: { type: String, required: true, unique: true },
        role: { type: String, enum: UserRole, required: true },
        isEmailVerified: { type: Boolean, default: false },
        avatar: { type: String, default: ""}
    },
    { timestamps: true }
);

export const UserModel = model<IUser>("User", UserSchema);