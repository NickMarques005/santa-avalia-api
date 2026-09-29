import { USER_ROLE_ENUM } from "@enums/userRole";
import { UserDocument } from "@app-types/models/user.model.types";
import { Model, Schema, model } from "mongoose";
import { APP_USER_STATUS_ENUM } from "@enums/appUserStatus";

const UserSchema = new Schema<UserDocument>(
  {
    uid: { type: String, required: true },
    name: { type: String, required: true },
    username: { type: String, required: true, unique: true },
    status: { type: String, enum: Object.values(APP_USER_STATUS_ENUM), required: true },
    email: { type: String, required: true, unique: true },
    role: { type: String, enum: Object.values(USER_ROLE_ENUM), required: true },
    isEmailVerified: { type: Boolean, default: false },
    avatar: { type: String, default: "" },
    avatarId: { type: String, default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: String, default: null },
    isAnonymized: { type: Boolean, default: false },
    anonymizedAt: { type: Date, default: null },
    requiresPasswordSetup: { type: Boolean, default: false },
    staticPopups: {
      welcome: {
        completedAt: { type: Date, default: null },
      },
    },
  },
  { timestamps: true }
);

export const UserModel: Model<UserDocument> = model<UserDocument>("User", UserSchema);
