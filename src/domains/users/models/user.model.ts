import { UserRole } from "@enums/userRole";
import { UserDocument } from "@app-types/models/user.model.types";
import mongoose, { Model, Schema, model } from "mongoose";

const UserSchema = new Schema<UserDocument>(
  {
    uid: { type: String, required: true },
    name: { type: String, required: true },
    username: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    role: { type: String, enum: Object.values(UserRole), required: true },
    isEmailVerified: { type: Boolean, default: false },
    avatar: { type: String, default: "" },
    avatarId: { type: String, default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const UserModel: Model<UserDocument> = model<UserDocument>("User", UserSchema);
