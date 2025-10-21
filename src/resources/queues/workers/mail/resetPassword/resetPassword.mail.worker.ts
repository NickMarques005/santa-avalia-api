import { Worker } from 'bullmq';
import { sendResetPasswordEmailProcessor } from './resetPassword.mail.processor';
import { getBullMQRedisConnection } from '@resources/database/redis/redis.connection';

/**
 * Inicializa um worker que escuta a fila 'send-reset-password-email'
 * e executa o processor correspondente para enviar o e-mail de redefinição.
 */
export const sendResetPasswordEmailWorker = async () => {
    const connection = await getBullMQRedisConnection();

    const worker = new Worker(
        'send-reset-password-email',
        sendResetPasswordEmailProcessor,
        {
            connection,
            concurrency: 5,
        }
    );

    worker.on('completed', job => {
        console.log(`✅ Job de envio de reset de senha concluído (ID: ${job.id})`);
    });

    worker.on('failed', (job, err) => {
        console.error(`❌ Job de reset de senha falhou (ID: ${job?.id}):`, err);
    });
};
