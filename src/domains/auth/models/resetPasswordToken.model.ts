import mongoose from 'mongoose';

const resetPasswordTokenSchema = new mongoose.Schema({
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

resetPasswordTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ResetPasswordTokenModel = mongoose.model('Reset_Password_Token', resetPasswordTokenSchema);