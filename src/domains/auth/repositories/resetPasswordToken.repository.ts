
import crypto from "crypto";
import { ResetPasswordTokenModel } from "../models/resetPasswordToken.model";

export const createResetPasswordToken = async (userId: string) => {
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60); // 1 hora

    await ResetPasswordTokenModel.create({ userId, token, expiresAt });

    console.log("Token de reset de senha: ", token);

    return token;
};

export const findResetPasswordTokenByUserId = async (userId: string) => {
    return ResetPasswordTokenModel.findOne({ userId });
}

export const findResetPasswordToken = async (token: string) => {
    return ResetPasswordTokenModel.findOne({ token });
};

export const deleteResetPasswordToken = async (token: string) => {
    return ResetPasswordTokenModel.deleteOne({ token });
};
