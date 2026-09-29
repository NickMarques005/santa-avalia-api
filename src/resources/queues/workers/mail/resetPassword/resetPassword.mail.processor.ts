import { Job } from 'bullmq';
import { resetPasswordMailService } from '@resources/mail';

/**
 * Função que será executada toda vez que um job for retirado da fila.
 * Recebe o job com os dados para enviar o e-mail de redefinição de senha.
 */
export const sendResetPasswordEmailProcessor = async (job: Job) => {
    const { name, email, resetLink } = job.data.payload;

    await resetPasswordMailService({
        name,
        email,
        resetLink,
    });
};
