import mongoose from 'mongoose';

const verificationAccountTokenSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        required: true,
        ref: 'User',
    },
    token: {
        type: String,
        required: true,
    },
    expiresAt: {
        type: Date,
        required: true,
    },
}, {
    timestamps: true,
});

verificationAccountTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const VerificationAccountTokenModel = mongoose.model('Verification_Account_Token', verificationAccountTokenSchema);