import { Worker } from 'bullmq';
import { sendAccountVerificationEmailProcessor } from './accountVerification.mail.processor';
import { getBullMQRedisConnection } from '@resources/database/redis/redis.connection';

/**
 * Função que inicializa um worker que "escuta" a fila 'send-account-verification-email'.
 * Sempre que um job for adicionado, esse worker irá processá-lo usando a função sendAccountVerificationEmailProcessor.
 * 
 * O worker roda continuamente e pode processar múltiplos jobs em paralelo (concurrency).
 */
export const sendAccountVerificationEmailWorker = async () => {
    const connection = await getBullMQRedisConnection();

    const worker = new Worker(
        'send-account-verification-email',
        sendAccountVerificationEmailProcessor,
        {
            connection,
            concurrency: 5,
        }
    );

    worker.on('completed', job => {
        console.log(`✅ Job de envio de email concluído (ID: ${job.id})`);
    });

    worker.on('failed', (job, err) => {
        console.error(`❌ Job falhou (ID: ${job?.id}):`, err);
    });
};
