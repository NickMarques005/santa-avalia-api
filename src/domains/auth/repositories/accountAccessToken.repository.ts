import crypto from 'crypto';
import { AccountAccessTokenModel } from '../models/accountAccessToken.model';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas
const COOLDOWN_MS = 60 * 60 * 1000;        // 1 hora entre requisições

export const createAccountAccessToken = async (userId: string): Promise<string> => {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

    await AccountAccessTokenModel.create({
        userId,
        token,
        type: 'reactivation',
        usedAt: null,
        expiresAt,
    });

    return token;
};

export const findAccountAccessToken = async (token: string) => {
    return AccountAccessTokenModel.findOne({ token });
};

export const findActiveTokenByUserId = async (userId: string) => {
    const cutoff = new Date(Date.now() - COOLDOWN_MS);
    return AccountAccessTokenModel.findOne({
        userId,
        type: 'reactivation',
        usedAt: null,
        createdAt: { $gte: cutoff },
    });
};

export const markTokenAsUsed = async (token: string): Promise<void> => {
    await AccountAccessTokenModel.updateOne({ token }, { $set: { usedAt: new Date() } });
};

export const deleteAccountAccessToken = async (token: string): Promise<void> => {
    await AccountAccessTokenModel.deleteOne({ token });
};
