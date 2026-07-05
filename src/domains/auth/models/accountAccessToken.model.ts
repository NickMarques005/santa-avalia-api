import mongoose, { Types } from 'mongoose';

export type AccountAccessTokenType = 'reactivation';

export interface IAccountAccessToken {
    userId: Types.ObjectId;
    token: string;
    type: AccountAccessTokenType;
    usedAt: Date | null;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
}

const accountAccessTokenSchema = new mongoose.Schema<IAccountAccessToken>({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        required: true,
        ref: 'User',
    },
    token: {
        type: String,
        required: true,
        unique: true,
    },
    type: {
        type: String,
        enum: ['reactivation'],
        required: true,
    },
    usedAt: {
        type: Date,
        default: null,
    },
    expiresAt: {
        type: Date,
        required: true,
    },
}, {
    timestamps: true,
});

accountAccessTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
accountAccessTokenSchema.index({ userId: 1, type: 1 });

export const AccountAccessTokenModel = mongoose.model<IAccountAccessToken>(
    'Account_Access_Token',
    accountAccessTokenSchema,
);
