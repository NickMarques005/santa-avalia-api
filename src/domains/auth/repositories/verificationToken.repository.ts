import crypto from 'crypto';
import { VerificationAccountTokenModel } from '../models/verificationAccountToken.model';

export const createVerificationAccountToken = async (userId: string) => {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60); // 1 hora de expiração

    await VerificationAccountTokenModel.create({
        userId,
        token,
        expiresAt
    });

    console.log("Token de verificação de conta: ", token);

    return token;
};

export const findVerificationAccountTokenByUserId = async (userId: string) => {
    return VerificationAccountTokenModel.findOne({ userId });
}

export const findVerificationAccountToken = async (token: string) => {
    return VerificationAccountTokenModel.findOne({ token });
};

export const deleteVerificationToken = async (token: string) => {
    await VerificationAccountTokenModel.deleteOne({ token });
};